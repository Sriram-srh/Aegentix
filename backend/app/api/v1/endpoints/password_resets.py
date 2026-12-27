"""Admin-only password reset request review endpoints."""

from __future__ import annotations

import math

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_settings_dep, require_permission
from app.core.config import Settings
from app.core.permissions import Permission
from app.core.rate_limit import enforce_limit
from app.models.enums import PasswordResetStatus
from app.models.user import User
from app.schemas.common import Page
from app.schemas.password_reset import (
    ApprovePasswordResetResponse,
    PasswordResetRequestOut,
    RejectPasswordResetRequest,
)
from app.services import password_service

router = APIRouter(prefix="/password-resets", tags=["password-resets"])


@router.get("", response_model=Page[PasswordResetRequestOut])
def list_password_resets(
    status: PasswordResetStatus | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _admin: User = Depends(require_permission(Permission.USERS_MANAGE)),
    db: Session = Depends(get_db),
) -> Page[PasswordResetRequestOut]:
    items, total = password_service.list_password_reset_requests(
        db, status_filter=status, page=page, page_size=page_size
    )
    pages = max(1, math.ceil(total / page_size))
    return Page(items=items, total=total, page=page, page_size=page_size, pages=pages)


@router.post("/{request_id}/approve", response_model=ApprovePasswordResetResponse)
def approve_password_reset(
    request_id: int,
    request: Request,
    admin: User = Depends(require_permission(Permission.USERS_MANAGE)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> ApprovePasswordResetResponse:
    enforce_limit(
        request,
        "approvals",
        f"user:{admin.id}",
        settings.rate_limit_approvals_per_minute,
    )
    return password_service.approve_password_reset_request(
        db, admin=admin, request_id=request_id, settings=settings
    )


@router.post("/{request_id}/reject", response_model=PasswordResetRequestOut)
def reject_password_reset(
    request_id: int,
    request: Request,
    payload: RejectPasswordResetRequest | None = None,
    admin: User = Depends(require_permission(Permission.USERS_MANAGE)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> PasswordResetRequestOut:
    enforce_limit(
        request,
        "approvals",
        f"user:{admin.id}",
        settings.rate_limit_approvals_per_minute,
    )
    return password_service.reject_password_reset_request(
        db,
        admin=admin,
        request_id=request_id,
        note=payload.note if payload else None,
    )
