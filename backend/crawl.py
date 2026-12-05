"""Read a small website by following same-site links from a starting page.

Every request goes through ingest.fetch_url, so the same address checks apply
to each page, to robots.txt and to redirects. A crawl is bounded by a page
count, a request count and a time budget.
"""

import logging
import time
from collections import Counter, deque
from urllib.parse import urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

import config
import ingest

logger = logging.getLogger("chatrieval.crawl")

AGENT = "ChatrievalBot"
PAUSE_SECONDS = 0.2  # between requests, to go easy on the site
MAX_CRAWL_DELAY = 3.0
CHARS_PER_CHUNK = 900  # roughly; stops reading once a session would be full

NOT_PAGES = (
    ".7z .avi .bin .bmp .css .csv .dmg .doc .docx .exe .gif .gz .ico .iso .jpeg "
    ".jpg .js .json .m4a .mov .mp3 .mp4 .msi .ogg .pdf .png .ppt .pptx .rar .rss "
    ".svg .tar .tgz .tif .tiff .wav .webm .webp .woff .woff2 .xls .xlsx .xml .zip"
).split()

DISALLOWED = "This site's robots.txt does not allow crawling that address."


def site_of(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")


def clean_link(link: str, site: str) -> str | None:
    """The link without its fragment, or None if it should not be followed."""
    try:
        parts = urlsplit(link)
        port = parts.port
    except ValueError:
        return None

    if parts.scheme not in {"http", "https"} or not parts.hostname:
        return None
    if parts.username or parts.password or site_of(link) != site:
        return None
    if port not in (None, 443 if parts.scheme == "https" else 80):
        return None
    # Query strings mostly lead to filters, sorting and endless calendars.
    if parts.query or parts.path.lower().endswith(tuple(NOT_PAGES)):
        return None

    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    return urlunsplit((parts.scheme, host, parts.path or "/", "", ""))


def page_key(url: str) -> str:
    """Treats /docs, /docs/ and /docs/index.html as one page."""
    parts = urlsplit(url)
    path = parts.path
    for index in ("index.html", "index.htm"):
        if path.endswith("/" + index):
            path = path[: -len(index)]
    return f"{site_of(url)}{path.rstrip('/')}?{parts.query}"


def _section(url: str) -> str:
    """The folder a page lives in. Links inside it are read first."""
    path = urlsplit(url).path
    head, _, last = path.rpartition("/")
    if "." in last:
        return head + "/"
    return path.rstrip("/") + "/"


class Robots:
    """robots.txt rules, fetched once per origin."""

    def __init__(self, deadline: float):
        self.deadline = deadline
        self.rules: dict[tuple[str, str], RobotFileParser | ingest.IngestError] = {}

    def _load(self, url: str) -> RobotFileParser:
        parts = urlsplit(url)
        key = (parts.scheme, parts.netloc)
        if key not in self.rules:
            try:
                self.rules[key] = self._fetch(urlunsplit((*key, "/robots.txt", "", "")))
            except ingest.IngestError as exc:
                self.rules[key] = exc  # do not ask a failing server again
        found = self.rules[key]
        if isinstance(found, ingest.IngestError):
            raise found
        return found

    def _fetch(self, target: str) -> RobotFileParser:
        lines: list[str] = []
        try:
            body = ingest.fetch_url(target, deadline=self.deadline)[2]
            lines = body.decode("utf-8", errors="replace").splitlines()
        except ingest.IngestError as exc:
            if exc.status is None:
                raise
            # A missing file allows everything; a failing server does not.
            if exc.status >= 500 or exc.status == 429:
                raise ingest.IngestError(
                    "The site's robots.txt is unavailable, so it was not crawled."
                ) from exc
        rules = RobotFileParser()
        rules.parse(lines)
        return rules

    def allows(self, url: str) -> bool:
        return self._load(url).can_fetch(AGENT, url)

    def delay(self, url: str) -> float:
        wanted = self._load(url).crawl_delay(AGENT) or 0
        return max(PAUSE_SECONDS, min(float(wanted), MAX_CRAWL_DELAY))


def _read(url: str, deadline: float):
    """Return (final_url, title, text, links) for one page."""
    final, content_type, body, charset = ingest.fetch_url(url, deadline=deadline)
    if content_type in {"text/html", "application/xhtml+xml"}:
        return (final, *ingest.read_html(body, charset, final))
    if content_type == "text/plain":
        return final, "", ingest.decode_text(body, charset).strip(), []
    raise ingest.IngestError(
        "A whole-site import has to start from a web page. Add this file on its own."
    )


def crawl_site(start: str) -> ingest.ParsedDocument:
    deadline = time.monotonic() + config.SITE_TIMEOUT_SECONDS
    max_pages = config.MAX_SITE_PAGES
    max_requests = max_pages * 3
    max_chars = config.MAX_CHUNKS * CHARS_PER_CHUNK

    start = start.strip()
    ingest._check_url(start)
    robots = Robots(deadline)
    if not robots.allows(start):
        raise ingest.IngestError(DISALLOWED)

    # Problems with the first page are reported; later ones are skipped.
    first = _read(start, deadline)
    home = first[0]
    if not robots.allows(home):
        raise ingest.IngestError(DISALLOWED)

    site = site_of(home)
    section = _section(home)
    near: deque[str] = deque()  # same folder as the first page
    far: deque[str] = deque()
    queued = {page_key(start), page_key(home)}
    read: set[str] = set()
    texts: set[str] = set()
    pages: list[dict] = []
    requests, size = 1, 0

    def keep(url, title, text, links):
        nonlocal size
        read.add(page_key(url))
        for link in links:
            target = clean_link(link, site)
            if target and page_key(target) not in queued:
                queued.add(page_key(target))
                inside = urlsplit(target).path.startswith(section)
                (near if inside else far).append(target)
        if text and text not in texts:
            texts.add(text)
            size += len(text)
            pages.append({"text": text, "page": None, "url": url, "title": title[:100]})

    keep(*first)

    while (
        (near or far)
        and len(pages) < max_pages
        and requests < max_requests
        and size < max_chars
        and time.monotonic() < deadline
    ):
        url = (near or far).popleft()
        try:
            if not robots.allows(url):
                continue
            time.sleep(robots.delay(url))
            requests += 1
            final, title, text, links = _read(url, deadline)
            # A redirect may leave the site or land somewhere already read.
            if site_of(final) != site or page_key(final) in read:
                continue
            if final != url and not robots.allows(final):
                continue
        except ingest.IngestError as exc:
            logger.info("Skipped %s: %s", url, exc)
            continue
        except Exception:
            # One malformed link or page must not lose the rest of the site.
            logger.warning("Skipped %s", url, exc_info=True)
            continue
        keep(final, title, text, links)

    if not pages:
        raise ingest.IngestError(ingest.NO_TEXT)

    # Many sites repeat one title everywhere, so add the path to tell pages apart.
    titles = Counter(p["title"] for p in pages)
    for page in pages:
        path = urlsplit(page["url"]).path or "/"
        if not page["title"]:
            page["title"] = f"{site}{path}"[:140]
        elif titles[page["title"]] > 1:
            page["title"] = f"{page['title']} ({path})"[:140]

    return ingest.ParsedDocument(
        site[:120],
        "site",
        pages,
        url=home,
        web_pages=len(pages),
        truncated=bool(near or far),
    )
