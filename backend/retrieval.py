"""Embeddings, hybrid (FAISS + BM25) search and optional reranking."""

import logging
import math
import re
from collections import Counter

import faiss
import numpy as np

import config

logger = logging.getLogger("chatrieval.retrieval")

CANDIDATES = 20
RRF_K = 60
DENSE_WEIGHT = 0.6
KEYWORD_WEIGHT = 0.4
MAX_PER_DOCUMENT = 3
SUMMARY_CHUNKS = 12

_embedder = None
_reranker = None


def load_models() -> None:
    global _embedder, _reranker
    from fastembed import TextEmbedding

    logger.info("Loading embedding model %s ...", config.EMBEDDING_MODEL)
    _embedder = TextEmbedding(
        model_name=config.EMBEDDING_MODEL, cache_dir=config.EMBEDDING_CACHE_DIR
    )

    if config.RERANKER_ENABLED:
        try:
            from fastembed.rerank.cross_encoder import TextCrossEncoder

            _reranker = TextCrossEncoder(
                model_name=config.RERANKER_MODEL,
                cache_dir=config.EMBEDDING_CACHE_DIR,
            )
        except Exception:
            logger.exception("Reranker unavailable; continuing without it")


def models_ready() -> bool:
    return _embedder is not None


def reranker_active() -> bool:
    return _reranker is not None


def embed_texts(texts: list[str]) -> np.ndarray:
    """L2-normalised float32 vectors, so inner product equals cosine."""
    vectors = np.asarray(list(_embedder.embed(texts, batch_size=32)), dtype="float32")
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return vectors / norms


def tokenize(text: str) -> list[str]:
    return re.findall(r"\w+", text.casefold())


class BM25:
    """Okapi BM25 keyword scoring."""

    def __init__(self, texts: list[str], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.counts = [Counter(tokenize(t)) for t in texts]
        self.lengths = [sum(c.values()) for c in self.counts]
        self.average = (sum(self.lengths) / len(self.lengths)) if texts else 0.0
        frequency = Counter(term for c in self.counts for term in c)
        total = len(texts)
        self.idf = {
            term: math.log(1 + (total - n + 0.5) / (n + 0.5))
            for term, n in frequency.items()
        }

    def scores(self, query: str) -> list[float]:
        terms = set(tokenize(query))
        result = []
        for counts, length in zip(self.counts, self.lengths):
            norm = self.k1 * (1 - self.b + self.b * length / (self.average or 1))
            result.append(
                sum(
                    self.idf[t] * counts[t] * (self.k1 + 1) / (counts[t] + norm)
                    for t in terms
                    if t in counts
                )
            )
        return result


class Corpus:
    """An immutable, searchable snapshot of a session's chunks."""

    def __init__(self, chunks: list[dict], vectors: np.ndarray):
        self.chunks = chunks
        self.vectors = vectors
        self.index = None
        if chunks:
            self.index = faiss.IndexFlatIP(vectors.shape[1])
            self.index.add(vectors)
        self.bm25 = BM25([c["text"] for c in chunks])

    def add(self, chunks: list[dict], vectors: np.ndarray) -> "Corpus":
        if not self.chunks:
            return Corpus(chunks, vectors)
        return Corpus(self.chunks + chunks, np.vstack([self.vectors, vectors]))

    def remove(self, doc_id: str) -> "Corpus":
        keep = [i for i, c in enumerate(self.chunks) if c["doc_id"] != doc_id]
        return Corpus([self.chunks[i] for i in keep], self.vectors[keep])

    def search(
        self, query: str, top_k: int = 5, doc_ids: set[str] | None = None
    ) -> list[dict]:
        if not self.chunks or not query.strip():
            return []

        allowed = {
            i for i, c in enumerate(self.chunks)
            if doc_ids is None or c["doc_id"] in doc_ids
        }
        if not allowed:
            return []

        query_vector = embed_texts([query])
        # Exact search over a few thousand vectors is cheap, and ranking all
        # of them keeps document filtering correct.
        scores, positions = self.index.search(query_vector, len(self.chunks))
        cosine = {int(p): float(s) for s, p in zip(scores[0], positions[0]) if p >= 0}
        dense = [int(p) for p in positions[0] if int(p) in allowed][:CANDIDATES]

        keyword_scores = self.bm25.scores(query)
        keyword = sorted(
            (i for i in allowed if keyword_scores[i] > 0),
            key=lambda i: -keyword_scores[i],
        )[:CANDIDATES]

        fused: dict[int, float] = {}
        for ranking, weight in ((dense, DENSE_WEIGHT), (keyword, KEYWORD_WEIGHT)):
            for rank, i in enumerate(ranking, start=1):
                fused[i] = fused.get(i, 0.0) + weight / (RRF_K + rank)
        ranked = sorted(fused, key=lambda i: -fused[i])

        if _reranker is not None:
            ranked = ranked[:CANDIDATES]
            try:
                relevance = list(
                    _reranker.rerank(query, [self.chunks[i]["text"] for i in ranked])
                )
                ranked = [i for _, i in sorted(zip(relevance, ranked), key=lambda p: -p[0])]
            except Exception:
                logger.exception("Reranking failed; using fused order")

        return [
            {**self.chunks[i], "score": cosine.get(i, 0.0)}
            for i in self._diversify(ranked, top_k)
        ]

    def _diversify(self, ranked: list[int], top_k: int) -> list[int]:
        """Stop one document from filling every slot when others also match."""
        chosen, overflow, used = [], [], Counter()
        for i in ranked:
            doc_id = self.chunks[i]["doc_id"]
            if used[doc_id] < MAX_PER_DOCUMENT:
                used[doc_id] += 1
                chosen.append(i)
            else:
                overflow.append(i)
        return (chosen[:top_k] + overflow)[:top_k]

    def sample(self, doc_ids: set[str] | None = None, limit: int = SUMMARY_CHUNKS):
        """Evenly spaced passages across each document, for summaries."""
        groups: dict[str, list[int]] = {}
        for i, c in enumerate(self.chunks):
            if doc_ids is None or c["doc_id"] in doc_ids:
                groups.setdefault(c["doc_id"], []).append(i)
        if not groups:
            return []

        share = max(1, limit // len(groups))
        picked = []
        for positions in groups.values():
            n = min(share, len(positions))
            step = (len(positions) - 1) / max(1, n - 1)
            picked.extend(dict.fromkeys(positions[round(k * step)] for k in range(n)))
        return [{**self.chunks[i], "score": None} for i in picked[:limit]]


_SUMMARY_TRIGGER = re.compile(
    r"\b(summari[sz]e|summary|overview|key (points|takeaways)|main (points|ideas)"
    r"|what (is|are) .{0,30}about)\b",
    re.IGNORECASE,
)
_GENERIC_WORDS = set(
    "summarize summarise summary overview key main points takeaways ideas what is are "
    "about the a an my this that these those it its them file files document documents "
    "pdf page text please give me of provide can you could short brief quick detailed "
    "again all both in uploaded here each from".split()
)


def is_broad_request(question: str) -> bool:
    """True for "summarize this", false for "summarize the refund policy"."""
    return bool(_SUMMARY_TRIGGER.search(question)) and set(tokenize(question)) <= _GENERIC_WORDS
