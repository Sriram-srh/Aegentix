"""FastAPI application factory for AEGENTIX.

Run locally with:
    uvicorn app.main:create_app --factory --reload
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import csrf_protection_middleware
from app.core.runtime import Runtime
from app.db.seed import seed_all

logger = logging.getLogger("aegentix.main")


def create_app(settings: Settings | None = None, runtime: Runtime | None = None) -> FastAPI:
    """Build the API application with its runtime, middleware and routes."""
    effective_settings = settings or (runtime.settings if runtime is not None else get_settings())
    configure_logging(effective_settings.log_level)
    owns_runtime = runtime is None
    if runtime is None:
        runtime = Runtime.create(effective_settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        active_runtime: Runtime = app.state.runtime
        if active_runtime.settings.seed_on_startup:
            seed_all(active_runtime.session_factory)
        try:
            yield
        finally:
            if owns_runtime:
                active_runtime.close()

    docs_enabled = not effective_settings.is_production
    app = FastAPI(
        title="AEGENTIX API",
        description="Secure AI agent orchestration platform. Intelligent Agents. Secured Actions.",
        version=effective_settings.app_version,
        lifespan=lifespan,
        docs_url="/docs" if docs_enabled else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )
    app.state.runtime = runtime

    register_exception_handlers(app)
    # Middleware order: the last added is outermost, so CORS wraps CSRF/security middleware.
    app.middleware("http")(csrf_protection_middleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=effective_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", effective_settings.csrf_header_name],
        expose_headers=["Retry-After"],
        max_age=600,
    )

    app.include_router(api_router, prefix=effective_settings.api_v1_prefix)

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {
            "name": effective_settings.app_name,
            "version": effective_settings.app_version,
            "status": "running",
        }

    return app
