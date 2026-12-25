"""Audit log query services (ADMIN only, append-only storage)."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import ForbiddenError, NotFoundError
from app.core.permissions import Permission, has_permission
from app.models.audit import AuditLog
from app.models.execution import AgentExecution
from app.models.user import User


def _require_audit_reader(actor: User) -> None:
    if not actor.is_active or not has_permission(actor.role, Permission.AUDIT_READ):
        raise ForbiddenError("Administrator access is required to read audit logs.")


def list_audit_logs(
    db: Session,
    actor: User,
    *,
    page: int,
    page_size: int,
    execution_id: int | None = None,
    event_type: str | None = None,
    user_id: int | None = None,
    outcome: str | None = None,
) -> tuple[list[AuditLog], int]:
    _require_audit_reader(actor)
    stmt = select(AuditLog)
    if execution_id is not None:
        stmt = stmt.where(AuditLog.execution_id == execution_id)
    if event_type:
        stmt = stmt.where(AuditLog.event_type == event_type)
    if user_id is not None:
        stmt = stmt.where(AuditLog.user_id == user_id)
    if outcome:
        stmt = stmt.where(AuditLog.outcome == outcome)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(
            stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return list(rows), total


def list_execution_audit_logs(
    db: Session,
    actor: User,
    execution_id: int,
    *,
    page: int,
    page_size: int,
) -> tuple[list[AuditLog], int]:
    _require_audit_reader(actor)
    execution = db.get(AgentExecution, execution_id)
    if execution is None:
        raise NotFoundError("The execution was not found.")
    return list_audit_logs(db, actor, page=page, page_size=page_size, execution_id=execution_id)
