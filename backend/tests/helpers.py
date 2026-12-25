"""Small shared helpers for HTTP-level tests."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.security import create_access_token

DEFAULT_PASSWORD = "Correct-Horse-9-Battery"
ORIGIN = "http://localhost:5173"
API = "/api/v1"


@dataclass
class CookieSession:
    user: dict[str, Any]
    csrf_token: str
    headers: dict[str, str]


def login_cookie(client: TestClient, username: str, password: str = DEFAULT_PASSWORD) -> CookieSession:
    response = client.post(f"{API}/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    data = response.json()
    return CookieSession(
        user=data["user"],
        csrf_token=data["csrf_token"],
        headers={"Origin": ORIGIN, "X-CSRF-Token": data["csrf_token"]},
    )


def bearer_headers(settings: Settings, user_id: int) -> dict[str, str]:
    token, _ = create_access_token(user_id, settings)
    return {"Authorization": f"Bearer {token}"}


def create_record_row(
    runtime: Any,
    owner_id: int,
    *,
    title: str = "Seed record",
    content: str = "",
    category: str = "general",
) -> int:
    """Insert a record directly (for arranging cross-user or ownership tests)."""
    from app.models.record import Record

    with runtime.session_factory() as session:
        row = Record(owner_id=owner_id, title=title, content=content, category=category)
        session.add(row)
        session.commit()
        session.refresh(row)
        record_id = row.id
        session.expunge(row)
        return record_id


def audit_events(runtime: Any, execution_id: int | None = None) -> list[dict[str, Any]]:
    from sqlalchemy import select

    from app.models.audit import AuditLog

    with runtime.session_factory() as session:
        stmt = select(AuditLog).order_by(AuditLog.id.asc())
        if execution_id is not None:
            stmt = stmt.where(AuditLog.execution_id == execution_id)
        rows = session.execute(stmt).scalars().all()
        return [
            {
                "event_type": row.event_type,
                "outcome": row.outcome,
                "user_id": row.user_id,
                "execution_id": row.execution_id,
                "resource_type": row.resource_type,
                "resource_id": row.resource_id,
                "event_details": row.event_details or {},
            }
            for row in rows
        ]
