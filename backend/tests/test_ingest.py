import gzip

import httpx
import pytest

import config
import ingest
import retrieval


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://localhost/",
        "http://10.0.0.5/",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "ftp://example.com/",
        "http://user:pass@example.com/",
        "http://example.com:8080/",
    ],
)
def test_unsafe_urls_are_rejected(url):
    with pytest.raises(ingest.IngestError):
        ingest.fetch_url(url)


def public_dns(monkeypatch):
    real = ingest.resolve_public_address
    monkeypatch.setattr(
        ingest,
        "resolve_public_address",
        lambda host, port: "93.184.216.34" if host == "example.com" else real(host, port),
    )


def test_redirect_to_private_address_is_blocked(monkeypatch):
    public_dns(monkeypatch)
    transport = httpx.MockTransport(
        lambda r: httpx.Response(302, headers={"location": "http://127.0.0.1/admin"})
    )
    with pytest.raises(ingest.IngestError, match="public"):
        ingest.fetch_url("http://example.com/", transport=transport)


def test_connection_is_pinned_to_checked_address(monkeypatch):
    public_dns(monkeypatch)
    seen = {}

    def handler(request):
        seen.update(host=request.url.host, header=request.headers["host"])
        return httpx.Response(
            200,
            headers={"content-type": "text/plain", "content-encoding": "gzip"},
            stream=httpx.ByteStream(gzip.compress(b"hello world")),
        )

    result = ingest.fetch_url("https://example.com/a", transport=httpx.MockTransport(handler))
    assert result[2] == b"hello world"
    assert seen == {"host": "93.184.216.34", "header": "example.com"}


def test_compressed_bomb_is_capped(monkeypatch):
    public_dns(monkeypatch)
    monkeypatch.setattr(config, "MAX_URL_MB", 1)
    bomb = gzip.compress(b"0" * (5 * 1024 * 1024))
    transport = httpx.MockTransport(
        lambda r: httpx.Response(200, headers={"content-encoding": "gzip"}, stream=httpx.ByteStream(bomb))
    )
    with pytest.raises(ingest.IngestError, match="larger"):
        ingest.fetch_url("http://example.com/", transport=transport)


def test_html_is_reduced_to_readable_text(monkeypatch):
    html = b"<html><head><title>Guide</title></head><body><nav>Menu</nav><main><p>Real content</p></main><script>x()</script></body></html>"
    monkeypatch.setattr(ingest, "fetch_url", lambda url: (url, "text/html", html, "utf-8"))
    document = ingest.parse_url("https://example.com/guide")
    assert document.name == "Guide" and document.pages[0]["text"] == "Real content"


def test_keyword_match_is_found():
    chunks = [
        {"text": f"general text number {i}", "doc_id": "a"} for i in range(30)
    ] + [{"text": "error code ZX-9913 means overheating", "doc_id": "a"}]
    corpus = retrieval.Corpus(chunks, retrieval.embed_texts([c["text"] for c in chunks]))
    assert "ZX-9913" in corpus.search("ZX-9913", 3)[0]["text"]


def test_broad_request_detection():
    assert retrieval.is_broad_request("Summarize this document")
    assert retrieval.is_broad_request("What is the file about ?")
    assert not retrieval.is_broad_request("Summarize the refund policy")
    assert not retrieval.is_broad_request("How many items are in the invoice?")
