"""Tests run offline: embeddings and Groq are replaced with fakes."""

import hashlib
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

os.environ.setdefault("GROQ_API_KEY", "test-key")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import config  # noqa: E402
import llm  # noqa: E402
import ratelimit  # noqa: E402
import retrieval  # noqa: E402
import sessions  # noqa: E402


class FakeEmbedder:
    """Hashed bag of words: texts sharing words get similar vectors."""

    def embed(self, texts, batch_size=32):
        for text in texts:
            vector = np.zeros(128, dtype="float32")
            for word in retrieval.tokenize(text):
                vector[int(hashlib.md5(word.encode()).hexdigest(), 16) % 128] += 1
            yield vector


class FakeGroq:
    def __init__(self):
        self.calls = []
        self.answer = ["The refund window ", "is 30 days [1]."]
        self.rewrite = "refund window for damaged items"
        self.failures = {}
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def create(self, model, messages, **kwargs):
        self.calls.append({"model": model, "messages": messages, **kwargs})
        if model in self.failures and kwargs.get("stream"):
            raise self.failures[model]
        if kwargs.get("stream"):
            return iter(
                SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=t))])
                for t in self.answer
            )
        message = SimpleNamespace(content=self.rewrite)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


@pytest.fixture
def groq_fake(monkeypatch):
    fake = FakeGroq()
    monkeypatch.setattr(llm, "_client", fake)
    return fake


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    monkeypatch.setattr(retrieval, "_embedder", FakeEmbedder())
    monkeypatch.setattr(retrieval, "load_models", lambda: None)
    monkeypatch.setattr(config, "CHAT_RATE_PER_MINUTE", 0)
    monkeypatch.setattr(config, "UPLOAD_RATE_PER_MINUTE", 0)
    sessions.clear()
    ratelimit.clear()


@pytest.fixture
def client(groq_fake):
    from fastapi.testclient import TestClient

    import main

    with TestClient(main.app) as test_client:
        yield test_client
