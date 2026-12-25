"""Admin user and role management endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_runtime, require_permission
from app.core.config import Settings
from app.core.permissions import Permission
from app.core.rate_limit import enforce_limit
from app.core.runtime import Runtime
from app.models.enums import Role
from app.models.user import User
from app.schemas.common import Page
from app.schemas.user import UserOut, UserUpdateRequest
from app.services import user_service

router = APIRouter(prefix="/users", tags=["users"])


def _pages(total: int, page_size: int) -> int:
    return (total + page_size - 1) // page_size if total > 0 else 0


@router.get("", response_model=Page[UserOut])
def list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    query: str | None = Query(default=None, max_length=100),
    role: Role | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission(Permission.USERS_MANAGE)),
) -> Page[UserOut]:
    rows, total = user_service.list_users(
        db, actor, page=page, page_size=page_size, query=query, role=role, is_active=is_active
    )
    return Page[UserOut](
        items=[UserOut.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=_pages(total, page_size),
    )


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission(Permission.USERS_MANAGE)),
    runtime: Runtime = Depends(get_runtime),
) -> UserOut:
    settings: Settings = runtime.settings
    enforce_limit(request, "default", f"user:{actor.id}", settings.rate_limit_default_per_minute)
    user = user_service.update_user(db, actor, user_id, payload)
    return UserOut.model_validate(user)
