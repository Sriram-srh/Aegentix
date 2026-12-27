"""Shared pytest fixtures for AEGENTIX backend tests.

Integration tests require a real PostgreSQL database. By default they use the
portable local test cluster on port 55432; override with AEGENTIX_TEST_DATABASE_URL.
The test connection must be allowed to bypass audit triggers for fixture cleanup
(the local `postgres` superuser is). No paid external services are used.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings  # noqa: E402
from app.core.database import session_scope  # noqa: E402
from app.core.runtime import Runtime  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.db.seed import seed_all  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models.enums import Role  # noqa: E402
from app.models.user import User  # noqa: E402
from tests.fakes import FakeLLMProvider  # noqa: E402
from tests.helpers import DEFAULT_PASSWORD, ORIGIN  # noqa: E402

DEFAULT_TEST_DB_URL = "postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test"
TEST_JWT_SECRET = "aegentix-test-secret-0123456789abcdef-0123456789abcdef"
APP_TABLE_NAMES = (
    "audit_logs",
    "notifications",
    "password_reset_requests",
    "tool_executions",
    "approval_requests",
    "agent_executions",
    "agent_sessions",
    "records",
    "knowledge_articles",
    "tool_registry",
    "users",
)


@pytest.fixture(scope="session")
def database_url() -> str:
    return os.environ.get("AEGENTIX_TEST_DATABASE_URL", DEFAULT_TEST_DB_URL)


@pytest.fixture(scope="session")
def test_settings(database_url: str) -> Settings:
    if not database_url.startswith("postgresql"):
        pytest.exit("AEGENTIX backend tests require a PostgreSQL test database.", returncode=2)
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    previous = os.environ.get("ALEMBIC_DATABASE_URL")
    os.environ["ALEMBIC_DATABASE_URL"] = database_url
    try:
        command.upgrade(cfg, "head")
    except Exception as exc:  # pragma: no cover - environment failure path
        pytest.exit(
            "Could not run migrations against the PostgreSQL test database "
            f"({type(exc).__name__}). Start the local PostgreSQL and set "
            "AEGENTIX_TEST_DATABASE_URL (see docs/operations.md).",
            returncode=2,
        )
    finally:
        if previous is None:
            os.environ.pop("ALEMBIC_DATABASE_URL", None)
        else:
            os.environ["ALEMBIC_DATABASE_URL"] = previous
    return Settings(
        environment="test",
        database_url=database_url,
        migration_database_url=database_url,
        jwt_secret_key=TEST_JWT_SECRET,
        checkpoint_backend="postgres",
        seed_on_startup=False,
        rate_limit_enabled=True,
        rate_limit_auth_per_minute=10000,
        rate_limit_agent_per_minute=10000,
        rate_limit_approvals_per_minute=10000,
        rate_limit_default_per_minute=10000,
        cors_origins=f"{ORIGIN},http://127.0.0.1:5173",
        cookie_secure=False,
        cookie_samesite="lax",
    )


@pytest.fixture(scope="session")
def fake_llm() -> FakeLLMProvider:
    return FakeLLMProvider()


@pytest.fixture(scope="session")
def runtime(test_settings: Settings, fake_llm: FakeLLMProvider) -> Iterator[Runtime]:
    rt = Runtime.create(test_settings, llm_provider=fake_llm)
    try:
        yield rt
    finally:
        rt.close()


@pytest.fixture(scope="session")
def app(test_settings: Settings, runtime: Runtime) -> FastAPI:
    return create_app(settings=test_settings, runtime=runtime)


@pytest.fixture
def reset_state(runtime: Runtime, fake_llm: FakeLLMProvider) -> Iterator[None]:
    """Truncate all application + checkpoint state, reset limits and re-seed."""
    fake_llm.reset()
    runtime.rate_limiter.reset()
    with runtime.engine.begin() as conn:
        conn.execute(text("SET LOCAL session_replication_role = 'replica'"))
        existing = set(
            conn.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = current_schema()")
            ).scalars()
        )
        tables = [name for name in APP_TABLE_NAMES if name in existing]
        tables += [
            name for name in ("checkpoint_writes", "checkpoint_blobs", "checkpoints") if name in existing
        ]
        conn.execute(text(f"TRUNCATE TABLE {', '.join(tables)} RESTART IDENTITY CASCADE"))
    seed_all(runtime.session_factory)
    yield


@pytest.fixture
def db(runtime: Runtime, reset_state: None) -> Iterator[Session]:
    session = runtime.session_factory()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client(app: FastAPI, reset_state: None) -> Iterator[TestClient]:
    with TestClient(app, base_url="http://testserver") as test_client:
        yield test_client


@pytest.fixture
def make_client(app: FastAPI, reset_state: None) -> Iterator[Callable[[], TestClient]]:
    created: list[TestClient] = []

    def _make() -> TestClient:
        extra = TestClient(app, base_url="http://testserver")
        created.append(extra)
        return extra

    yield _make
    for extra in created:
        extra.close()


@pytest.fixture
def user_factory(runtime: Runtime, reset_state: None) -> Callable[..., User]:
    """Insert a user with a known password and role, bypassing the public VIEWER-only signup."""

    def _create(
        username: str,
        *,
        role: Role = Role.VIEWER,
        is_active: bool = True,
        password: str = DEFAULT_PASSWORD,
        email: str | None = None,
    ) -> User:
        with session_scope(runtime.session_factory) as session:
            user = User(
                username=username,
                email=email or f"{username}@example.com",
                password_hash=hash_password(password),
                role=role,
                is_active=is_active,
            )
            session.add(user)
            session.flush()
            session.refresh(user)
            session.expunge(user)
            return user

    return _create


@pytest.fixture
def session_factory(runtime: Runtime, reset_state: None) -> sessionmaker[Session]:
    return runtime.session_factory


@pytest.fixture
def app_runtime(client: TestClient) -> Runtime:
    """Runtime for tests that already requested the client fixture."""
    return client.app.state.runtime  # type: ignore[attr-defined]


def run_sql(runtime: Runtime, statement: str) -> Any:  # pragma: no cover - ad hoc test helper
    with runtime.engine.begin() as conn:
        return conn.execute(text(statement))
