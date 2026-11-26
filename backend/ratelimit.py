# Spam protection for public endpoints: a sliding-window limit per client IP.
#
# Kept in memory, so it is per server process and resets on restart. That is fine for stopping floods of fake
# orders and enquiries; behind several workers use a shared store (e.g. Redis) if you need exact limits.
import time
from collections import deque

from fastapi import HTTPException, Request

from config import TRUSTED_PROXY_COUNT

_hits: dict[str, deque] = {}
_MAX_KEYS = 20000


def client_ip(request: Request) -> str:
    """The caller's IP. X-Forwarded-For can be forged by the caller, so only the entries added by OUR proxies
    count: with TRUSTED_PROXY_COUNT=1 (one proxy in front) the last entry is the one the proxy saw."""
    fwd = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    if fwd and TRUSTED_PROXY_COUNT > 0:
        return fwd[max(len(fwd) - TRUSTED_PROXY_COUNT, 0)]
    return request.client.host if request.client else "unknown"


def _prune(now: float) -> None:
    for key in [k for k, q in _hits.items() if not q or q[-1] < now - 3600]:
        _hits.pop(key, None)


def rate_limit(name: str, limit: int, window_seconds: int):
    """FastAPI dependency: allow `limit` requests per `window_seconds` per IP for the endpoint group `name`."""
    async def dependency(request: Request) -> None:
        now = time.time()
        key = f"{name}|{client_ip(request)}"
        if len(_hits) > _MAX_KEYS:
            _prune(now)
        q = _hits.setdefault(key, deque())
        while q and q[0] <= now - window_seconds:
            q.popleft()
        if len(q) >= limit:
            retry = max(int(q[0] + window_seconds - now) + 1, 1)
            raise HTTPException(status_code=429, detail="Too many requests. Please wait a few minutes and try again.",
                                headers={"Retry-After": str(retry)})
        q.append(now)
    return dependency
