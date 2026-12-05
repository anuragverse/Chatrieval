"""Environment-driven settings."""

import os

from dotenv import load_dotenv

load_dotenv()


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


def _bool_env(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _list_env(name: str, default: str) -> list[str]:
    raw = os.getenv(name, default)
    return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]


GROQ_API_KEY = os.getenv("GROQ_API_KEY")
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
# Tried in order if the main model is rate limited or unavailable.
GROQ_FALLBACK_MODELS = _list_env("GROQ_FALLBACK_MODELS", "openai/gpt-oss-20b")
# Small model used to turn follow-up questions into standalone searches.
GROQ_REWRITE_MODEL = os.getenv("GROQ_REWRITE_MODEL", "openai/gpt-oss-20b")
# Optional: "low" | "medium" | "high". Empty uses the model's default.
GROQ_REASONING_EFFORT = os.getenv("GROQ_REASONING_EFFORT", "").strip()

EMBEDDING_MODEL = os.getenv(
    "EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"
)
EMBEDDING_CACHE_DIR = os.getenv("FASTEMBED_CACHE_PATH") or None

# Optional cross-encoder reranking. Off by default: it needs more RAM.
RERANKER_ENABLED = _bool_env("RERANKER_ENABLED")
RERANKER_MODEL = os.getenv("RERANKER_MODEL", "Xenova/ms-marco-MiniLM-L-6-v2")

ALLOWED_ORIGINS = _list_env(
    "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
)
ALLOWED_ORIGIN_REGEX = os.getenv("ALLOWED_ORIGIN_REGEX") or None

# Limits (protect RAM and your Groq quota on a public deployment)
MAX_FILES = _int_env("MAX_FILES", 5)  # per upload
MAX_DOCUMENTS = _int_env("MAX_DOCUMENTS", 10)  # per session
MAX_FILE_MB = _int_env("MAX_FILE_MB", 20)
MAX_PAGES = _int_env("MAX_PAGES", 300)  # PDF pages per session
MAX_CHUNKS = _int_env("MAX_CHUNKS", 3000)  # per session
MAX_URL_MB = _int_env("MAX_URL_MB", 5)
# Whole-website import. MAX_SITE_PAGES=0 turns it off.
MAX_SITE_PAGES = _int_env("MAX_SITE_PAGES", 20)
SITE_TIMEOUT_SECONDS = _int_env("SITE_TIMEOUT_SECONDS", 45)
MAX_QUESTION_CHARS = _int_env("MAX_QUESTION_CHARS", 2000)
SESSION_TTL_MINUTES = _int_env("SESSION_TTL_MINUTES", 60)
MAX_SESSIONS = _int_env("MAX_SESSIONS", 50)

# Requests per minute per client IP. 0 disables the limit.
CHAT_RATE_PER_MINUTE = _int_env("CHAT_RATE_PER_MINUTE", 20)
UPLOAD_RATE_PER_MINUTE = _int_env("UPLOAD_RATE_PER_MINUTE", 8)
SITE_RATE_PER_MINUTE = _int_env("SITE_RATE_PER_MINUTE", 3)
# Set to true only when the app sits behind a reverse proxy that appends
# X-Forwarded-For (Render, Hugging Face Spaces and similar).
TRUST_PROXY_HEADERS = _bool_env("TRUST_PROXY_HEADERS")
