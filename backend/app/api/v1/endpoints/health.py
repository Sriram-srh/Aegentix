"""Public health endpoint for local development and container health checks."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.runtime import Runtime

router = APIRouter(prefix="/health", tags=["health"])


@router.get("")
def health(request: Request) -> JSONResponse:
    runtime: Runtime = request.app.state.runtime
    database_ok = False
    db = None
    try:
        db = runtime.session_factory()
        db.execute(text("SELECT 1"))
        database_ok = True
    except Exception:
        database_ok = False
    finally:
        if db is not None:
            db.close()
    status = "ok" if database_ok else "degraded"
    payload = {
        "status": status,
        "app": runtime.settings.app_name,
        "version": runtime.settings.app_version,
        "database": "ok" if database_ok else "unavailable",
    }
    return JSONResponse(status_code=200 if database_ok else 503, content=payload)
