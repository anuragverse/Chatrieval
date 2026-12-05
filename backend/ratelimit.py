"""A small sliding-window limiter, per client IP."""

import threading
import time
from collections import deque

from fastapi import HTTPException, Request

import config

WINDOW_SECONDS = 60
_hits: dict[tuple[str, str], deque] = {}
_lock = threading.Lock()


def client_ip(request: Request) -> str:
    if config.TRUST_PROXY_HEADERS:
        forwarded = request.headers.get("x-forwarded-for", "")
        # The last entry is the one added by your own proxy.
        last = forwarded.split(",")[-1].strip()
        if last:
            return last
    return request.client.host if request.client else "unknown"


def check(request: Request, bucket: str, limit: int) -> None:
    if limit <= 0:
        return
    now = time.monotonic()
    key = (bucket, client_ip(request))
    with _lock:
        if len(_hits) > 5000:
            for old in [k for k, q in _hits.items() if now - q[-1] > WINDOW_SECONDS]:
                del _hits[old]
        queue = _hits.setdefault(key, deque())
        while queue and now - queue[0] > WINDOW_SECONDS:
            queue.popleft()
        if len(queue) >= limit:
            wait = int(WINDOW_SECONDS - (now - queue[0])) + 1
            raise HTTPException(
                429,
                f"Too many requests. Try again in {wait} seconds.",
                headers={"Retry-After": str(wait)},
            )
        queue.append(now)


def clear() -> None:
    with _lock:
        _hits.clear()
