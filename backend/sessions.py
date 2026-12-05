"""In-memory sessions. Run a single worker process."""

import threading
import time
import uuid

import numpy as np

import config
from retrieval import Corpus


class Session:
    def __init__(self):
        self.id = str(uuid.uuid4())
        self.documents: dict[str, dict] = {}
        self.corpus = Corpus([], np.empty((0, 0), dtype="float32"))
        self.lock = threading.Lock()  # serialises changes to documents
        self.last_used = time.time()

    def describe(self) -> dict:
        return {
            "session_id": self.id,
            "documents": list(self.documents.values()),
            "chunk_count": len(self.corpus.chunks),
        }


_sessions: dict[str, Session] = {}
_lock = threading.Lock()


def _purge_expired_locked() -> None:
    cutoff = time.time() - config.SESSION_TTL_MINUTES * 60
    for key in [k for k, s in _sessions.items() if s.last_used < cutoff]:
        del _sessions[key]


def save(session: Session) -> None:
    with _lock:
        _purge_expired_locked()
        while session.id not in _sessions and len(_sessions) >= config.MAX_SESSIONS:
            del _sessions[min(_sessions, key=lambda k: _sessions[k].last_used)]
        session.last_used = time.time()
        _sessions[session.id] = session


def get(session_id: str) -> Session | None:
    with _lock:
        _purge_expired_locked()
        session = _sessions.get(session_id)
        if session:
            session.last_used = time.time()
        return session


def delete(session_id: str) -> None:
    with _lock:
        _sessions.pop(session_id, None)


def clear() -> None:
    with _lock:
        _sessions.clear()
