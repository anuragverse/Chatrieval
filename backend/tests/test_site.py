import pytest

import config
import crawl
import ingest
import llm

ROBOTS = "User-agent: *\nDisallow: /private\n"


def page(title, body, *links):
    anchors = "".join(f'<a href="{link}">link</a>' for link in links)
    return f"<html><head><title>{title}</title></head><body><nav>{anchors}</nav><main>{body}</main></body></html>"


SITE = {
    "https://example.com/docs/": page(
        "Handbook",
        "Welcome to the handbook.",
        "refunds", "/docs/shipping#times", "/private/salaries", "/about",
        "https://other.org/page", "/logo.png", "/docs/?sort=new", "mailto:a@example.com",
        "/docs/index.html", "/docs/broken", "http://[bad",
    ),
    "https://example.com/docs/refunds": page(
        "Refunds", "Damaged items are refunded within thirty days.", "/docs/"
    ),
    "https://example.com/docs/shipping": page("Shipping", "Shipping takes five days."),
    "https://example.com/about": page("Handbook", "About our company."),
    "https://example.com/private/salaries": page("Secret", "Salaries."),
}


@pytest.fixture
def web(monkeypatch):
    """A fake website behind ingest.fetch_url. Returns the addresses requested."""
    pages = dict(SITE)
    robots = {"text": ROBOTS, "status": None}
    asked = []

    def fetch(url, transport=None, deadline=None):
        asked.append(url)
        if url.endswith("/robots.txt"):
            if robots["status"]:
                raise ingest.IngestError("refused", status=robots["status"])
            return url, "text/plain", robots["text"].encode(), "utf-8"
        if url not in pages:
            raise ingest.IngestError("The page returned HTTP 404.", status=404)
        return url, "text/html", pages[url].encode(), "utf-8"

    monkeypatch.setattr(ingest, "fetch_url", fetch)
    monkeypatch.setattr(crawl, "PAUSE_SECONDS", 0)
    monkeypatch.setattr(config, "SITE_RATE_PER_MINUTE", 0)
    return type("Web", (), {"pages": pages, "robots": robots, "asked": asked})


def test_follows_same_site_links_only(web):
    document = crawl.crawl_site("https://example.com/docs/")
    urls = [p["url"] for p in document.pages]
    # The starting folder is read before the rest of the site.
    assert urls == [
        "https://example.com/docs/",
        "https://example.com/docs/refunds",
        "https://example.com/docs/shipping",
        "https://example.com/about",
    ]
    assert document.name == "example.com" and document.type == "site"
    assert document.web_pages == 4 and not document.truncated
    asked = " ".join(web.asked)
    for unwanted in ("other.org", "private", "logo.png", "sort=", "index.html", "mailto"):
        assert unwanted not in asked
    assert web.asked.count("https://example.com/robots.txt") == 1
    # A title used twice gets the path added.
    assert document.pages[0]["title"] == "Handbook (/docs/)"
    assert document.pages[1]["title"] == "Refunds"


def test_page_limit(web, monkeypatch):
    monkeypatch.setattr(config, "MAX_SITE_PAGES", 2)
    document = crawl.crawl_site("https://example.com/docs/")
    assert document.web_pages == 2 and document.truncated


def test_time_budget(web, monkeypatch):
    monkeypatch.setattr(config, "SITE_TIMEOUT_SECONDS", 0)
    document = crawl.crawl_site("https://example.com/docs/")
    assert document.web_pages == 1 and document.truncated


def test_request_limit_when_links_are_dead(web, monkeypatch):
    monkeypatch.setattr(config, "MAX_SITE_PAGES", 3)
    web.pages["https://example.com/docs/"] = page("Home", "Hi.", *[f"x{i}" for i in range(50)])
    crawl.crawl_site("https://example.com/docs/")
    assert len([u for u in web.asked if not u.endswith("robots.txt")]) == 9


def test_redirect_off_site_is_ignored(web, monkeypatch):
    original = ingest.fetch_url

    def fetch(url, transport=None, deadline=None):
        if url.endswith("/docs/refunds"):
            return "https://elsewhere.net/x", "text/html", b"<main>Elsewhere</main>", "utf-8"
        return original(url)

    monkeypatch.setattr(ingest, "fetch_url", fetch)
    document = crawl.crawl_site("https://example.com/docs/")
    assert all("elsewhere" not in p["url"] for p in document.pages)


def test_one_broken_page_does_not_end_the_import(web, monkeypatch):
    original = ingest.fetch_url

    def fetch(url, transport=None, deadline=None):
        if url.endswith("/docs/refunds"):
            raise ValueError("Invalid IPv6 URL")  # e.g. a malformed redirect
        return original(url)

    monkeypatch.setattr(ingest, "fetch_url", fetch)
    assert crawl.crawl_site("https://example.com/docs/").web_pages == 3


def test_robots_rules(web):
    with pytest.raises(ingest.IngestError, match="robots.txt does not allow"):
        crawl.crawl_site("https://example.com/private/salaries")
    assert "https://example.com/private/salaries" not in web.asked

    web.robots["status"] = 404  # no robots.txt: everything is allowed
    assert crawl.crawl_site("https://example.com/private/salaries").web_pages == 1

    web.robots["status"] = 503
    with pytest.raises(ingest.IngestError, match="unavailable"):
        crawl.crawl_site("https://example.com/docs/")


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://localhost/", "ftp://example.com/"])
def test_crawl_refuses_unsafe_addresses(url):
    with pytest.raises(ingest.IngestError):
        crawl.crawl_site(url)


def test_site_import_cites_each_page(client, web):
    response = client.post(
        "/api/documents/url", json={"url": "https://example.com/docs/", "crawl": True}
    )
    assert response.status_code == 200, response.text
    data = response.json()
    (document,) = data["documents"]
    assert document["type"] == "site" and document["web_pages"] == 4
    assert document["pages"] == 0 and document["truncated"] is False

    answer = client.post(
        "/api/chat",
        json={"session_id": data["session_id"], "question": "damaged items refunded thirty days"},
    ).json()
    first = answer["sources"][0]
    assert first["source"] == "Refunds"
    assert first["url"] == "https://example.com/docs/refunds"
    assert first["doc_id"] == document["id"]


def test_single_page_stays_the_default(client, web):
    data = client.post("/api/documents/url", json={"url": "https://example.com/docs/"}).json()
    assert data["documents"][0]["type"] == "url"
    assert web.asked == ["https://example.com/docs/"]


def test_large_site_keeps_whole_pages(client, web, monkeypatch):
    monkeypatch.setattr(config, "MAX_CHUNKS", 2)
    monkeypatch.setattr(crawl, "CHARS_PER_CHUNK", 900)
    data = client.post(
        "/api/documents/url", json={"url": "https://example.com/docs/", "crawl": True}
    ).json()
    document = data["documents"][0]
    assert document["web_pages"] == 2 and document["chunk_count"] == 2
    assert document["truncated"] is True


def test_site_import_has_its_own_rate_limit(client, web, monkeypatch):
    monkeypatch.setattr(config, "SITE_RATE_PER_MINUTE", 1)
    body = {"url": "https://example.com/docs/", "crawl": True}
    assert client.post("/api/documents/url", json=body).status_code == 200
    assert client.post("/api/documents/url", json=body).status_code == 429


def test_site_import_can_be_turned_off(client, web, monkeypatch):
    monkeypatch.setattr(config, "MAX_SITE_PAGES", 0)
    body = {"url": "https://example.com/docs/", "crawl": True}
    assert client.post("/api/documents/url", json=body).status_code == 400
    assert not web.asked


def test_answer_length_changes_only_the_style_rule():
    prompts = {n: llm.system_prompt(n) for n in ("concise", "balanced", "detailed")}
    assert "2. Give the direct answer first and keep it concise.\n3." in prompts["balanced"]
    assert "one to three short sentences" in prompts["concise"]
    assert "explain it thoroughly" in prompts["detailed"]
    assert all("{style}" not in p and "ONLY the numbered passages" in p for p in prompts.values())


def test_answer_length_reaches_the_model(client, groq_fake):
    data = client.post(
        "/api/documents/upload", files={"files": ("a.txt", b"Refunds take thirty days.")}
    ).json()
    ask = {"session_id": data["session_id"], "question": "How long do refunds take?"}
    for length, phrase in (("detailed", "explain it thoroughly"), (None, "keep it concise")):
        body = {**ask, "answer_length": length} if length else ask
        assert client.post("/api/chat", json=body).status_code == 200
        assert phrase in groq_fake.calls[-1]["messages"][0]["content"]
    assert client.post("/api/chat", json={**ask, "answer_length": "huge"}).status_code == 422
