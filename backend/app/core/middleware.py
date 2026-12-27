"""HTTP security middleware: CSRF double-submit + Origin allowlist, headers, body cap."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.responses import Response

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.exceptions import error_payload
from app.core.runtime import Runtime
from app.core.security import constant_time_equals
from app.models.enums import AuditOutcome

logger = logging.getLogger("aegentix.middleware")

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
MAX_REQUEST_BODY_BYTES = 1_000_000


def _audit_csrf_failure(runtime: Runtime, path: str, reason: str) -> None:
    """Best-effort security audit for a rejected cross-site state-changing request."""
    db = None
    try:
        db = runtime.session_factory()
        write_audit(
            db,
            AuditEvent.CSRF_VALIDATION_FAILED,
            outcome=AuditOutcome.DENIED,
            resource_type="http_request",
            resource_id=path[:120],
            details={"reason": reason, "method": "UNSAFE"},
        )
        db.commit()
    except Exception:  # pragma: no cover - audit failure must not crash middleware
        logger.warning("Could not persist CSRF failure audit event", exc_info=True)
        if db is not None:
            try:
                db.rollback()
            except Exception:
                pass
    finally:
        if db is not None:
            db.close()


def _add_security_headers(response: Response) -> None:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
    response.headers.setdefault("Cross-Origin-Resource-Policy", "same-site")


async def csrf_protection_middleware(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    runtime: Runtime = request.app.state.runtime
    settings = runtime.settings
    path = request.url.path
    method = request.method.upper()

    # Bound request bodies before parsing. Chat input itself is capped in the schema/config.
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_REQUEST_BODY_BYTES:
                response = JSONResponse(
                    status_code=413,
                    content=error_payload("PAYLOAD_TOO_LARGE", "The request body is too large."),
                )
                _add_security_headers(response)
                return response
        except ValueError:
            response = JSONResponse(
                status_code=400,
                content=error_payload("BAD_REQUEST", "Invalid Content-Length header."),
            )
            _add_security_headers(response)
            return response

    api_prefix = settings.api_v1_prefix
    exempt_paths = {
        f"{api_prefix}/auth/login",
        f"{api_prefix}/auth/register",
        f"{api_prefix}/auth/forgot-password",
        f"{api_prefix}/auth/reset-password",
    }
    needs_csrf_check = method in UNSAFE_METHODS and path.startswith(api_prefix) and path not in exempt_paths

    if needs_csrf_check:
        authorization = request.headers.get("authorization", "")
        bearer_mode = authorization.lower().startswith("bearer ")
        access_cookie = request.cookies.get(settings.cookie_name)
        if not bearer_mode and access_cookie:
            origin = request.headers.get("origin", "").rstrip("/")
            cookie_token = request.cookies.get(settings.csrf_cookie_name)
            header_token = request.headers.get(settings.csrf_header_name)
            origin_ok = bool(origin) and origin in settings.cors_origins_list
            token_ok = constant_time_equals(cookie_token, header_token)
            if not (origin_ok and token_ok):
                reason = "origin_or_token_mismatch"
                if not origin:
                    reason = "missing_origin"
                elif not origin_ok:
                    reason = "origin_not_allowed"
                elif not token_ok:
                    reason = "csrf_token_mismatch"
                _audit_csrf_failure(runtime, path, reason)
                response = JSONResponse(
                    status_code=403,
                    content=error_payload(
                        "CSRF_VALIDATION_FAILED",
                        "The request could not be verified. Refresh the page and try again.",
                    ),
                )
                _add_security_headers(response)
                return response

    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled middleware-level error for %s %s", method, path)
        raise

    _add_security_headers(response)
    if path.startswith(f"{api_prefix}/auth/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response
