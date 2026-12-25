"""In-memory sliding-window rate limiter for single-worker MVP deployments.

Limitations (documented in docs/security.md):
- State is per process, so limits are not shared between workers or instances.
- A Redis-backed limiter is required before multi-worker deployment.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import Request

from app.core.exceptions import RateLimitError


class InMemoryRateLimiter:
    def __init__(self) -> None:
        self._events: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, bucket: str, identity: str, limit: int, window_seconds: int) -> None:
        """Raise RateLimitError if identity exceeded limit within the sliding window."""
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, identity)
        with self._lock:
            events = self._events[key]
            while events and events[0] <= cutoff:
                events.popleft()
            if len(events) >= limit:
                retry_after = max(1, int(events[0] + window_seconds - now) + 1)
                raise RateLimitError(retry_after=retry_after)
            events.append(now)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


def get_client_ip(request: Request) -> str:
    """Return the direct client address.

    Forwarded headers are deliberately not trusted unless a trusted proxy layer is
    configured; deployments behind a proxy must enforce limits at the edge as well.
    """
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_limit(request: Request, bucket: str, identity: str, limit: int) -> None:
    runtime = request.app.state.runtime
    if not runtime.settings.rate_limit_enabled:
        return
    runtime.rate_limiter.check(bucket, identity, limit, runtime.settings.rate_limit_window_seconds)


def auth_rate_limit(request: Request) -> None:
    runtime = request.app.state.runtime
    enforce_limit(
        request,
        "auth",
        f"ip:{get_client_ip(request)}",
        runtime.settings.rate_limit_auth_per_minute,
    )


def user_rate_limit(bucket: str, limit: int) -> Callable[..., None]:
    """Return a helper enforcing a limit keyed by authenticated user id."""

    def _check(request: Request, user_id: int) -> None:
        enforce_limit(request, bucket, f"user:{user_id}", limit)

    return _check
