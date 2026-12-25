"""Admin-only audit log endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_permission
from app.core.permissions import Permission
from app.models.user import User
from app.schemas.audit import AuditLogOut
from app.schemas.common import Page
from app.services import audit_service

router = APIRouter(prefix="/audit-logs", tags=["audit"])


def _pages(total: int, page_size: int) -> int:
    return (total + page_size - 1) // page_size if total > 0 else 0


@router.get("", response_model=Page[AuditLogOut])
def list_audit_logs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    execution_id: int | None = Query(default=None, ge=1),
    event_type: str | None = Query(default=None, max_length=64),
    user_id: int | None = Query(default=None, ge=1),
    outcome: str | None = Query(default=None, max_length=16),
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission(Permission.AUDIT_READ)),
) -> Page[AuditLogOut]:
    rows, total = audit_service.list_audit_logs(
        db,
        actor,
        page=page,
        page_size=page_size,
        execution_id=execution_id,
        event_type=event_type,
        user_id=user_id,
        outcome=outcome,
    )
    return Page[AuditLogOut](
        items=[AuditLogOut.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=_pages(total, page_size),
    )


@router.get("/{execution_id}", response_model=Page[AuditLogOut])
def get_execution_audit_logs(
    execution_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=100, ge=1, le=100),
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission(Permission.AUDIT_READ)),
) -> Page[AuditLogOut]:
    rows, total = audit_service.list_execution_audit_logs(
        db, actor, execution_id, page=page, page_size=page_size
    )
    return Page[AuditLogOut](
        items=[AuditLogOut.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=_pages(total, page_size),
    )
