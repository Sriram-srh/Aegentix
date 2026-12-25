"""Durable LangGraph checkpointer setup (PostgreSQL in production, SQLite for local/tests)."""

from __future__ import annotations

import logging
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from langgraph.checkpoint.base import BaseCheckpointSaver
from sqlalchemy.engine import make_url

from app.core.config import Settings

logger = logging.getLogger("aegentix.checkpoint")


def resolve_checkpoint_backend(settings: Settings) -> str:
    if settings.checkpoint_backend in {"postgres", "sqlite"}:
        return settings.checkpoint_backend
    return "postgres" if settings.database_url.startswith("postgresql") else "sqlite"


def postgres_conninfo(settings: Settings) -> str:
    """Convert the SQLAlchemy database URL into a libpq connection URI for psycopg."""
    url = make_url(settings.database_url)
    if not url.drivername.startswith("postgresql"):
        raise ValueError("PostgreSQL checkpointer requires a PostgreSQL database_url.")
    url = url.set(drivername="postgresql")
    return url.render_as_string(hide_password=False)


def resolve_sqlite_checkpoint_path(settings: Settings) -> Path:
    if settings.checkpoint_sqlite_path:
        return Path(settings.checkpoint_sqlite_path).expanduser().resolve()
    if settings.database_url.startswith("sqlite"):
        url = make_url(settings.database_url)
        database = url.database
        if database and database != ":memory:":
            return Path(database).expanduser().resolve().parent / "checkpoints.sqlite3"
    return (Path.cwd() / "data" / "checkpoints.sqlite3").resolve()


@dataclass
class CheckpointerHandle:
    backend: str
    saver: BaseCheckpointSaver
    _closer: Any = None

    def close(self) -> None:
        if self._closer is not None:
            try:
                self._closer()
            except Exception:  # pragma: no cover - best effort on shutdown
                logger.warning("Failed to close checkpointer cleanly", exc_info=True)
            finally:
                self._closer = None


def create_checkpointer(settings: Settings) -> CheckpointerHandle:
    """Open the configured checkpointer and ensure its schema exists."""
    backend = resolve_checkpoint_backend(settings)
    if backend == "postgres":
        from langgraph.checkpoint.postgres import PostgresSaver

        conninfo = postgres_conninfo(settings)
        context = PostgresSaver.from_conn_string(conninfo)
        saver = context.__enter__()
        try:
            if settings.auto_setup_checkpointer:
                saver.setup()
        except Exception:
            context.__exit__(None, None, None)
            raise

        def _close() -> None:
            context.__exit__(None, None, None)

        return CheckpointerHandle(backend="postgres", saver=saver, _closer=_close)

    from langgraph.checkpoint.sqlite import SqliteSaver

    path = resolve_sqlite_checkpoint_path(settings)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=5000")
        saver = SqliteSaver(conn)
        if settings.auto_setup_checkpointer:
            saver.setup()
    except Exception:
        conn.close()
        raise

    def _close_sqlite() -> None:
        conn.close()

    return CheckpointerHandle(backend="sqlite", saver=saver, _closer=_close_sqlite)
