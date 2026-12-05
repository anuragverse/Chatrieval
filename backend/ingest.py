"""Turn files and web pages into text pages, then into chunks."""

import ipaddress
import logging
import socket
import time
import zipfile
import zlib
from dataclasses import dataclass, field
from io import BytesIO
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from docx.table import Table
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

import config

logger = logging.getLogger("chatrieval.ingest")

SUPPORTED_EXTENSIONS = {".pdf": "pdf", ".docx": "docx", ".txt": "txt", ".md": "md"}
MAX_DOCX_UNPACKED_BYTES = 100 * 1024 * 1024
MAX_REDIRECTS = 3
URL_TIMEOUT_SECONDS = 20

text_splitter = RecursiveCharacterTextSplitter(
    chunk_size=1000,
    chunk_overlap=100,
    length_function=len,
)


class IngestError(ValueError):
    """A problem with the input that is safe to show to the user."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status  # HTTP status, when a web server refused


@dataclass
class ParsedDocument:
    name: str
    type: str
    pages: list[dict]  # {"text": str, "page": int | None}
    page_count: int = 0
    skipped_pages: list[int] = field(default_factory=list)
    url: str | None = None
    web_pages: int = 0  # set for whole-site imports
    truncated: bool = False  # the site had more pages than were read


def document_type(filename: str) -> str:
    dot = filename.rfind(".")
    extension = filename[dot:].lower() if dot >= 0 else ""
    if extension not in SUPPORTED_EXTENSIONS:
        raise IngestError("Unsupported file type. Use PDF, DOCX, TXT or MD.")
    return SUPPORTED_EXTENSIONS[extension]


def parse_file(content: bytes, filename: str) -> ParsedDocument:
    kind = document_type(filename)
    if not content:
        raise IngestError("The file is empty.")

    try:
        if kind == "pdf":
            return _parse_pdf(content, filename)
        if kind == "docx":
            return _parse_docx(content, filename)
        return _parse_text(content, filename, kind)
    except IngestError:
        raise
    except Exception as exc:
        logger.warning("Could not parse %s: %s", filename, exc)
        raise IngestError(
            "The file could not be read. It may be damaged or password protected."
        ) from exc


def _parse_pdf(content: bytes, filename: str) -> ParsedDocument:
    reader = PdfReader(BytesIO(content))
    page_count = len(reader.pages)
    if page_count > config.MAX_PAGES:
        raise IngestError(f"Too many pages. The limit is {config.MAX_PAGES}.")

    pages, skipped = [], []
    for number, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text()
        except Exception:
            text = None

        if text and text.strip():
            pages.append({"text": text.strip(), "page": number})
        else:
            skipped.append(number)  # image-only / scanned page

    if not pages:
        raise IngestError(
            "No selectable text found. Scanned PDFs are not supported (OCR is off)."
        )
    return ParsedDocument(filename, "pdf", pages, page_count, skipped)


def _parse_docx(content: bytes, filename: str) -> ParsedDocument:
    with zipfile.ZipFile(BytesIO(content)) as archive:
        if sum(i.file_size for i in archive.infolist()) > MAX_DOCX_UNPACKED_BYTES:
            raise IngestError("The document is too large once unpacked.")

    document = DocxDocument(BytesIO(content))
    lines = []
    for block in document.iter_inner_content():
        if isinstance(block, Table):
            for row in block.rows:
                cells = [cell.text.strip() for cell in row.cells]
                if any(cells):
                    lines.append(" | ".join(cells))
        elif block.text.strip():
            lines.append(block.text.strip())

    return _single_page(filename, "docx", "\n".join(lines))


def _parse_text(content: bytes, filename: str, kind: str) -> ParsedDocument:
    if b"\x00" in content[:4096] and not content.startswith((b"\xff\xfe", b"\xfe\xff")):
        raise IngestError("This does not look like a text file.")

    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = content.decode("utf-16")
    else:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = content.decode("cp1252", errors="replace")

    return _single_page(filename, kind, text)


def _single_page(name: str, kind: str, text: str, url: str | None = None):
    if not text.strip():
        raise IngestError("No readable text was found.")
    return ParsedDocument(name, kind, [{"text": text.strip(), "page": None}], url=url)


def build_chunks(document: ParsedDocument, doc_id: str) -> list[dict]:
    chunks = []
    for page in document.pages:
        for text in text_splitter.split_text(page["text"]):
            if text.strip():
                chunks.append(
                    {
                        "text": text,
                        "doc_id": doc_id,
                        # Pages of a website are cited by their own title and link.
                        "source": page.get("title") or document.name,
                        "type": document.type,
                        "page": page["page"],
                        "url": page.get("url") or document.url,
                    }
                )
    return chunks


def whole_pages(chunks: list[dict], room: int) -> list[dict]:
    """The leading web pages whose chunks fit in `room`, never half a page."""
    by_page: dict[str, list[dict]] = {}
    for chunk in chunks:
        by_page.setdefault(chunk["url"], []).append(chunk)
    kept: list[dict] = []
    for group in by_page.values():
        if len(kept) + len(group) > room:
            break
        kept += group
    return kept


# ---------------------------------------------------------------------------
# Web pages
#
# The server fetches a URL supplied by a stranger, so every hop is resolved
# and checked, and the connection is made to the checked address. That stops
# requests to localhost, private networks and cloud metadata services,
# including through redirects or DNS that changes between check and connect.
# ---------------------------------------------------------------------------


def resolve_public_address(host: str, port: int) -> str:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as exc:
        raise IngestError("The web address could not be resolved.") from exc

    addresses = []
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        mapped = getattr(ip, "ipv4_mapped", None)
        if mapped:
            ip = mapped
        if not ip.is_global or ip.is_multicast:
            raise IngestError("Only public web addresses are allowed.")
        addresses.append(ip)

    if not addresses:
        raise IngestError("The web address could not be resolved.")
    # Prefer IPv4: many small hosts have no IPv6 route.
    addresses.sort(key=lambda a: a.version)
    return str(addresses[0])


def _check_url(url: str):
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError as exc:
        raise IngestError("That is not a valid web address.") from exc

    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise IngestError("Enter a full http:// or https:// address.")
    if parts.username or parts.password:
        raise IngestError("Addresses containing credentials are not allowed.")

    default_port = 443 if parts.scheme == "https" else 80
    if port not in (None, default_port):
        raise IngestError("Custom ports are not allowed.")
    return parts, default_port


def fetch_url(
    url: str,
    transport: httpx.BaseTransport | None = None,
    deadline: float | None = None,
):
    """Return (final_url, content_type, body, charset)."""
    limit = config.MAX_URL_MB * 1024 * 1024
    own = time.monotonic() + URL_TIMEOUT_SECONDS
    deadline = own if deadline is None else min(own, deadline)
    current = url.strip()

    wait = max(1.0, min(10.0, deadline - time.monotonic()))
    with httpx.Client(
        timeout=wait, trust_env=False, follow_redirects=False, transport=transport
    ) as client:
        for _ in range(MAX_REDIRECTS + 1):
            parts, port = _check_url(current)
            address = resolve_public_address(parts.hostname, port)
            netloc = f"[{address}]" if ":" in address else address
            pinned = urlunsplit(
                (parts.scheme, netloc, parts.path or "/", parts.query, "")
            )
            host_header = parts.hostname.encode("idna").decode("ascii")

            try:
                with client.stream(
                    "GET",
                    pinned,
                    headers={
                        "Host": host_header,
                        "User-Agent": "ChatrievalBot/2.0",
                        "Accept": "text/html,text/plain,application/pdf",
                        "Accept-Encoding": "gzip",
                    },
                    extensions={"sni_hostname": host_header},
                ) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise IngestError("The page redirected without a target.")
                        current = urljoin(current, location)
                        continue

                    if response.status_code >= 400:
                        raise IngestError(
                            f"The page returned HTTP {response.status_code}.",
                            status=response.status_code,
                        )

                    body = _read_limited(response, limit, deadline)
                    content_type = response.headers.get("content-type", "")
                    return (
                        current,
                        content_type.split(";")[0].strip().lower(),
                        body,
                        response.charset_encoding,
                    )
            except httpx.HTTPError as exc:
                logger.warning("URL fetch failed: %s", exc)
                raise IngestError("The page could not be downloaded.") from exc

    raise IngestError("Too many redirects.")


def _read_limited(response: httpx.Response, limit: int, deadline: float) -> bytes:
    encoding = response.headers.get("content-encoding", "identity").lower()
    if encoding not in {"identity", "gzip", ""}:
        raise IngestError("The page uses an unsupported compression.")
    decompressor = zlib.decompressobj(16 + zlib.MAX_WBITS) if encoding == "gzip" else None

    body = bytearray()
    received = 0
    for block in response.iter_raw():
        received += len(block)
        if decompressor:
            try:
                block = decompressor.decompress(block, limit - len(body) + 1)
            except zlib.error as exc:
                raise IngestError("The page could not be decompressed.") from exc
        body.extend(block)
        if len(body) > limit or received > limit:
            raise IngestError(f"The page is larger than {config.MAX_URL_MB} MB.")
        if time.monotonic() > deadline:
            raise IngestError("The page took too long to download.")
    return bytes(body)


def parse_url(url: str) -> ParsedDocument:
    final_url, content_type, body, charset = fetch_url(url)

    if content_type == "application/pdf":
        name = urlsplit(final_url).path.rsplit("/", 1)[-1] or "document.pdf"
        if not name.lower().endswith(".pdf"):
            name += ".pdf"
        document = parse_file(body, name[:120])
        document.url = final_url
        return document

    if content_type not in {"text/html", "application/xhtml+xml", "text/plain"}:
        raise IngestError("The address must point to a web page, text file or PDF.")

    if content_type == "text/plain":
        text = decode_text(body, charset)
        return _single_page(final_url[:120], "url", text, url=final_url)

    title, text, _ = read_html(body, charset, final_url)
    name = (title or urlsplit(final_url).hostname or "Web page")[:120]
    if not text:
        raise IngestError(NO_TEXT)
    return _single_page(name, "url", text, url=final_url)


NO_TEXT = "No readable text found. Pages that need JavaScript are not supported."


def decode_text(body: bytes, charset: str | None) -> str:
    try:
        return body.decode(charset or "utf-8", errors="replace")
    except LookupError:
        return body.decode("utf-8", errors="replace")


def read_html(body: bytes, charset: str | None, url: str):
    """Return (title, readable text, absolute links) for an HTML page."""
    soup = BeautifulSoup(body, "html.parser", from_encoding=charset)
    title = soup.title.get_text(" ", strip=True) if soup.title else ""

    # Collect links first: menus are removed from the text but lead to pages.
    base_tag = soup.find("base", href=True)
    links = []
    try:
        base = urljoin(url, base_tag["href"]) if base_tag else url
    except ValueError:
        base = url
    for anchor in soup.find_all("a", href=True):
        try:
            links.append(urljoin(base, anchor["href"].strip()))
        except ValueError:
            continue

    for tag in soup(
        ["script", "style", "noscript", "svg", "nav", "footer", "aside", "form", "template"]
    ):
        tag.decompose()
    root = soup.find("main") or soup.find("article") or soup.body or soup
    lines = (line.strip() for line in root.get_text("\n").splitlines())
    text = "\n".join(line for line in lines if line)
    return title, text, links
