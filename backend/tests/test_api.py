import json
from io import BytesIO

import groq
import httpx
from docx import Document

import config
import sessions

POLICY = b"Refund policy: the refund window is 30 days for damaged items."
SHIPPING = b"Shipping takes five business days across the country."


def upload(client, *files, session_id=None):
    return client.post(
        "/api/documents/upload",
        files=[("files", (name, body)) for name, body in files],
        data={"session_id": session_id} if session_id else {},
    )


def events(response):
    parsed = []
    for block in response.text.strip().split("\n\n"):
        name, data = block.split("\n", 1)
        parsed.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return parsed


def test_upload_add_and_remove_documents(client):
    first = upload(client, ("policy.txt", POLICY)).json()
    sid = first["session_id"]
    second = upload(client, ("shipping.md", SHIPPING), session_id=sid).json()
    assert second["session_id"] == sid
    assert [d["name"] for d in second["documents"]] == ["policy.txt", "shipping.md"]

    doc_id = second["documents"][0]["id"]
    left = client.delete(f"/api/sessions/{sid}/documents/{doc_id}").json()
    assert [d["name"] for d in left["documents"]] == ["shipping.md"]
    answer = client.post("/api/chat", json={"session_id": sid, "question": "refund window"}).json()
    assert {s["source"] for s in answer["sources"]} == {"shipping.md"}


def test_docx_including_tables(client):
    document = Document()
    document.add_paragraph("Price list")
    table = document.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text, table.rows[0].cells[1].text = "Widget", "42"
    buffer = BytesIO()
    document.save(buffer)

    sid = upload(client, ("prices.docx", buffer.getvalue())).json()["session_id"]
    assert "Widget | 42" in sessions.get(sid).corpus.chunks[0]["text"]


def test_one_bad_file_does_not_fail_the_batch(client):
    body = upload(client, ("policy.txt", POLICY), ("photo.png", b"x"), ("empty.txt", b"")).json()
    assert [r["status"] for r in body["results"]] == ["indexed", "failed", "failed"]
    assert len(body["documents"]) == 1


def test_all_bad_files_returns_422(client):
    response = upload(client, ("broken.pdf", b"not a pdf"))
    assert response.status_code == 422
    assert "could not be read" in response.json()["detail"]


def test_duplicate_and_oversize_are_rejected(client, monkeypatch):
    sid = upload(client, ("a.txt", POLICY)).json()["session_id"]
    again = upload(client, ("b.txt", POLICY), session_id=sid).json()
    assert "already been added" in again["results"][0]["error"]
    monkeypatch.setattr(config, "MAX_FILE_MB", 0)
    assert upload(client, ("c.txt", SHIPPING)).status_code == 422


def test_stream_returns_sources_then_answer(client):
    sid = upload(client, ("policy.txt", POLICY)).json()["session_id"]
    result = events(client.post("/api/chat/stream", json={"session_id": sid, "question": "refund window?"}))
    names = [n for n, _ in result]
    assert names.index("sources") < names.index("token") and names[-1] == "done"
    assert "".join(d["text"] for n, d in result if n == "token") == "The refund window is 30 days [1]."
    source = next(d for n, d in result if n == "sources")["sources"][0]
    assert source["n"] == 1 and "30 days" in source["text"]


def test_follow_up_is_rewritten_and_old_citations_dropped(client, groq_fake):
    sid = upload(client, ("policy.txt", POLICY)).json()["session_id"]
    history = [
        {"role": "user", "content": "What is the refund window?"},
        {"role": "assistant", "content": "30 days [1]."},
    ]
    client.post("/api/chat", json={"session_id": sid, "question": "and for that?", "history": history})
    rewrite, answer = groq_fake.calls
    assert rewrite["model"] == config.GROQ_REWRITE_MODEL
    assert groq_fake.rewrite in answer["messages"][-1]["content"]
    assert {"role": "assistant", "content": "30 days ."} in answer["messages"]


def test_document_filter(client):
    body = upload(client, ("policy.txt", POLICY), ("shipping.txt", SHIPPING)).json()
    shipping = body["documents"][1]["id"]
    payload = {"session_id": body["session_id"], "question": "refund", "document_ids": [shipping]}
    sources = client.post("/api/chat", json=payload).json()["sources"]
    assert {s["doc_id"] for s in sources} == {shipping}
    assert client.post("/api/chat", json={**payload, "document_ids": []}).status_code == 400


def test_summary_samples_whole_document(client):
    text = "\n\n".join(f"Section {i}. " + "alpha beta gamma " * 50 for i in range(40)).encode()
    sid = upload(client, ("long.txt", text)).json()["session_id"]
    sources = client.post("/api/chat", json={"session_id": sid, "question": "Summarize this document"}).json()["sources"]
    assert len(sources) == 12
    assert "Section 0." in sources[0]["text"] and "Section 39." in sources[-1]["text"]


def test_falls_back_when_rate_limited(client, groq_fake):
    request = httpx.Request("POST", "https://api.groq.com")
    groq_fake.failures[config.GROQ_MODEL] = groq.RateLimitError(
        "slow down", response=httpx.Response(429, request=request), body=None
    )
    sid = upload(client, ("policy.txt", POLICY)).json()["session_id"]
    response = client.post("/api/chat", json={"session_id": sid, "question": "refund"})
    assert response.status_code == 200
    assert groq_fake.calls[-1]["model"] == config.GROQ_FALLBACK_MODELS[0]


def test_provider_errors_are_not_leaked(client, groq_fake):
    for model in [config.GROQ_MODEL, *config.GROQ_FALLBACK_MODELS]:
        groq_fake.failures[model] = RuntimeError("secret internal detail")
    sid = upload(client, ("policy.txt", POLICY)).json()["session_id"]
    response = client.post("/api/chat", json={"session_id": sid, "question": "refund"})
    assert response.status_code == 502 and "secret" not in response.text


def test_expired_session(client):
    response = client.post("/api/chat/stream", json={"session_id": "gone", "question": "hi"})
    assert response.status_code == 404


def test_rate_limit(client, monkeypatch):
    monkeypatch.setattr(config, "CHAT_RATE_PER_MINUTE", 2)
    codes = [client.post("/api/chat", json={"session_id": "x", "question": "q"}).status_code for _ in range(3)]
    assert codes == [404, 404, 429]
