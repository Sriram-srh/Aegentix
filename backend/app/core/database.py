"""SQLAlchemy engine and session helpers."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings


def is_postgres_url(url: str) -> bool:
    return url.startswith("postgresql")


def is_sqlite_url(url: str) -> bool:
    return url.startswith("sqlite")


def create_db_engine(settings: Settings, url: str | None = None, **engine_kwargs: Any) -> Engine:
    """Create a configured SQLAlchemy engine for PostgreSQL or SQLite."""
    db_url = url or settings.database_url
    kwargs: dict[str, Any] = {"echo": settings.db_echo, "future": True}
    if is_sqlite_url(db_url):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_pre_ping"] = True
        kwargs["pool_recycle"] = 300
        kwargs["pool_size"] = 5
        kwargs["max_overflow"] = 5
    kwargs.update(engine_kwargs)
    engine = create_engine(db_url, **kwargs)

    if is_sqlite_url(db_url):

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, connection_record):  # type: ignore[no-untyped-def]
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(
        bind=engine,
        class_=Session,
        autoflush=False,
        expire_on_commit=False,
        future=True,
    )


@contextmanager
def session_scope(factory: sessionmaker[Session]) -> Iterator[Session]:
    """Provide a transactional scope: commit on success, rollback on error."""
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
