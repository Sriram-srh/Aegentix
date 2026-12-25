"""ASGI entrypoint for uvicorn and containers.

Run with: ``uvicorn app.asgi:app``. Importing this module builds the app using
environment-based settings, so tests and tooling should keep importing the
``create_app`` factory from ``app.main`` instead.
"""

from __future__ import annotations

from app.main import create_app

app = create_app()
