"""Chatrieval API: document ingestion and grounded question answering."""

import hashlib
import json
import logging
import uuid
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import config
import crawl
import ingest
import llm
import ratelimit
import retrieval
import sessions

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("chatrieval")

TOP_K = 5
NOT_FOUND = "The selected documents do not contain enough information to answer this question."
SESSION_GONE = "Your documents have expired from the server. Add them again to continue."

if not config.GROQ_API_KEY:
    raise RuntimeError(
        "GROQ_API_KEY is missing. Add it to backend/.env or your host's environment variables."
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    retrieval.load_models()
    yield


app = FastAPI(
    title="Chatrieval API",
    description="Full-stack document RAG backend",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ALLOWED_ORIGINS,
    allow_origin_regex=config.ALLOWED_ORIGIN_REGEX,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)


def require_session(session_id: str) -> sessions.Session:
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(404, SESSION_GONE)
    return session


@app.get("/")
@app.get("/api/health")
def health():
    return {
        "status": "ok" if retrieval.models_ready() else "starting",
        "service": "Chatrieval API",
        "embedding_model": config.EMBEDDING_MODEL,
        "vector_store": "FAISS + BM25",
        "reranker": retrieval.reranker_active(),
        "llm": config.GROQ_MODEL,
        "limits": {
            "files_per_upload": config.MAX_FILES,
            "documents": config.MAX_DOCUMENTS,
            "file_mb": config.MAX_FILE_MB,
            "site_pages": config.MAX_SITE_PAGES,
        },
    }


# ---------------------------------------------------------------------------
# Documents
#
# These are plain `def` handlers on purpose: parsing and embedding are
# CPU-bound, so FastAPI runs them in a worker thread.
# ---------------------------------------------------------------------------


def _add_document(session: sessions.Session, parsed: ingest.ParsedDocument, digest: str):
    """Index one parsed document. The caller holds session.lock."""
    if any(d["digest"] == digest for d in session.documents.values()):
        raise ingest.IngestError("This document has already been added.")
    if len(session.documents) >= config.MAX_DOCUMENTS:
        raise ingest.IngestError(f"A conversation can hold {config.MAX_DOCUMENTS} documents.")

    total_pages = parsed.page_count + sum(d["pages"] for d in session.documents.values())
    if total_pages > config.MAX_PAGES:
        raise ingest.IngestError(f"Too many pages. The limit is {config.MAX_PAGES} in total.")

    doc_id = uuid.uuid4().hex[:12]
    chunks = ingest.build_chunks(parsed, doc_id)
    if not chunks:
        raise ingest.IngestError("No readable text was found.")
    room = config.MAX_CHUNKS - len(session.corpus.chunks)
    web_pages, truncated = parsed.web_pages, parsed.truncated
    if web_pages and len(chunks) > room:
        # Keep as many whole pages of a website as still fit.
        chunks = ingest.whole_pages(chunks, room)
        web_pages, truncated = len({c["url"] for c in chunks}), True
    if not chunks or len(chunks) > room:
        raise ingest.IngestError("These documents are too large for one conversation.")

    vectors = retrieval.embed_texts([c["text"] for c in chunks])
    session.corpus = session.corpus.add(chunks, vectors)
    document = {
        "id": doc_id,
        "name": parsed.name,
        "type": parsed.type,
        "url": parsed.url,
        "pages": parsed.page_count,
        "skipped_pages": parsed.skipped_pages,
        "web_pages": web_pages,
        "truncated": truncated,
        "chunk_count": len(chunks),
        "digest": digest,
    }
    session.documents = {**session.documents, doc_id: document}
    return document


def _index(session: sessions.Session, name: str, load):
    """Run `load` and index its result, reporting failure per document."""
    try:
        parsed, digest = load()
        with session.lock:
            document = _add_document(session, parsed, digest)
        return {"name": document["name"], "status": "indexed", "document": document}
    except ingest.IngestError as exc:
        return {"name": name, "status": "failed", "error": str(exc)}
    except Exception:
        logger.exception("Indexing failed for %s", name)
        return {"name": name, "status": "failed", "error": "Indexing failed on the server."}


def _finish(session: sessions.Session, results: list[dict]):
    if not session.documents:
        raise HTTPException(422, " ".join(f"{r['name']}: {r['error']}" for r in results))
    sessions.save(session)
    return {**session.describe(), "results": results}


def _existing_or_new(session_id: str | None) -> sessions.Session:
    # An expired id simply starts a fresh session.
    return (sessions.get(session_id) if session_id else None) or sessions.Session()


@app.post("/api/documents/upload")
def upload_documents(
    request: Request,
    files: Annotated[list[UploadFile], File(...)],
    session_id: Annotated[str | None, Form()] = None,
):
    ratelimit.check(request, "upload", config.UPLOAD_RATE_PER_MINUTE)
    if len(files) > config.MAX_FILES:
        raise HTTPException(400, f"You can upload at most {config.MAX_FILES} files at a time.")

    session = _existing_or_new(session_id)
    limit = config.MAX_FILE_MB * 1024 * 1024
    results = []

    for file in files:
        name = (file.filename or "Unnamed file")[:200]

        def load(file=file, name=name):
            content = file.file.read(limit + 1)
            if len(content) > limit:
                raise ingest.IngestError(f"Larger than {config.MAX_FILE_MB} MB.")
            return ingest.parse_file(content, name), hashlib.sha256(content).hexdigest()

        results.append(_index(session, name, load))

    return _finish(session, results)


class UrlRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    session_id: str | None = None
    crawl: bool = False  # follow links and read more pages of the same site


@app.post("/api/documents/url")
def add_url(request: Request, body: UrlRequest):
    if body.crawl:
        if config.MAX_SITE_PAGES <= 0:
            raise HTTPException(400, "Whole-site import is turned off on this server.")
        ratelimit.check(request, "site", config.SITE_RATE_PER_MINUTE)
    ratelimit.check(request, "upload", config.UPLOAD_RATE_PER_MINUTE)
    session = _existing_or_new(body.session_id)

    def load():
        read = crawl.crawl_site if body.crawl else ingest.parse_url
        parsed = read(body.url)
        text = "\n".join(p["text"] for p in parsed.pages)
        return parsed, hashlib.sha256(text.encode()).hexdigest()

    return _finish(session, [_index(session, body.url, load)])


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str):
    return require_session(session_id).describe()


@app.delete("/api/sessions/{session_id}", status_code=204)
def delete_session(session_id: str):
    sessions.delete(session_id)


@app.delete("/api/sessions/{session_id}/documents/{doc_id}")
def delete_document(session_id: str, doc_id: str):
    session = require_session(session_id)
    with session.lock:
        if doc_id not in session.documents:
            raise HTTPException(404, "That document is no longer in this conversation.")
        session.corpus = session.corpus.remove(doc_id)
        session.documents = {k: v for k, v in session.documents.items() if k != doc_id}
    return session.describe()


# ---------------------------------------------------------------------------
# Chat
# ---------------------------------------------------------------------------


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=20000)


class ChatRequest(BaseModel):
    session_id: str
    question: str = Field(max_length=config.MAX_QUESTION_CHARS)
    history: list[Turn] = Field(default_factory=list, max_length=20)
    # None searches every document in the session.
    document_ids: list[str] | None = Field(default=None, max_length=50)
    answer_length: llm.AnswerLength = "balanced"


def _prepare(request: Request, body: ChatRequest):
    ratelimit.check(request, "chat", config.CHAT_RATE_PER_MINUTE)
    question = body.question.strip()
    if not question:
        raise HTTPException(400, "Question cannot be empty.")
    if body.document_ids is not None and not body.document_ids:
        raise HTTPException(400, "Select at least one document.")
    return require_session(body.session_id), question


def _source_payload(passages: list[dict]) -> list[dict]:
    return [
        {
            "n": n,
            "doc_id": p["doc_id"],
            "source": p["source"],
            "type": p["type"],
            "page": p["page"],
            "url": p["url"],
            "score": None if p["score"] is None else round(p["score"], 4),
            "text": p["text"],
        }
        for n, p in enumerate(passages, start=1)
    ]


def _answer_events(session: sessions.Session, question: str, body: ChatRequest):
    """Yield (event, data) pairs shared by both chat endpoints."""
    history = llm.clean_history([t.model_dump() for t in body.history])
    doc_ids = None if body.document_ids is None else set(body.document_ids)
    broad = retrieval.is_broad_request(question)

    query = question
    if history and not broad:
        yield "status", {"stage": "Understanding your question"}
        query = llm.standalone_query(question, history)

    yield "status", {"stage": "Searching your documents"}
    corpus = session.corpus
    passages = corpus.sample(doc_ids) if broad else corpus.search(query, TOP_K, doc_ids)
    yield "sources", {"sources": _source_payload(passages), "search_query": query}

    if not passages:
        yield "token", {"text": NOT_FOUND}
    else:
        yield "status", {"stage": "Writing the answer"}
        asked = question if query == question else f"{question}\n(Meaning: {query})"
        messages = llm.build_messages(asked, passages, history, broad, body.answer_length)
        for text in llm.stream_answer(messages):
            yield "token", {"text": text}
    yield "done", {}


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/chat/stream")
def chat_stream(request: Request, body: ChatRequest):
    session, question = _prepare(request, body)

    def generate():
        try:
            for event, data in _answer_events(session, question, body):
                yield _sse(event, data)
        except llm.LLMError as exc:
            yield _sse("error", {"detail": str(exc)})
        except Exception:
            logger.exception("Chat stream failed")
            yield _sse("error", {"detail": "Something went wrong on the server."})

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/chat")
def chat(request: Request, body: ChatRequest):
    session, question = _prepare(request, body)
    answer, sources = [], []
    try:
        for event, data in _answer_events(session, question, body):
            if event == "token":
                answer.append(data["text"])
            elif event == "sources":
                sources = data["sources"]
    except llm.LLMError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"answer": "".join(answer).strip(), "sources": sources}
