"""Tool registry endpoints. Only admins may toggle enabled status; metadata is immutable."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_permission
from app.core.permissions import Permission
from app.core.rate_limit import enforce_limit
from app.models.user import User
from app.schemas.common import Page
from app.schemas.tool import ToolOut, ToolUpdateRequest
from app.services import tool_service

router = APIRouter(prefix="/tools", tags=["tools"])


@router.get("", response_model=Page[ToolOut])
def list_tools(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Page[ToolOut]:
    all_tools = tool_service.list_tools(db)
    total = len(all_tools)
    start = (page - 1) * page_size
    items = all_tools[start : start + page_size]
    pages = (total + page_size - 1) // page_size if total > 0 else 0
    return Page[ToolOut](items=items, total=total, page=page, page_size=page_size, pages=pages)


@router.get("/{tool_id}", response_model=ToolOut)
def get_tool(
    tool_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ToolOut:
    return tool_service.get_tool_by_id(db, tool_id)


@router.patch("/{tool_id}", response_model=ToolOut)
def update_tool(
    tool_id: int,
    payload: ToolUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission(Permission.TOOLS_MANAGE)),
) -> ToolOut:
    runtime = request.app.state.runtime
    enforce_limit(
        request,
        "default",
        f"user:{actor.id}",
        runtime.settings.rate_limit_default_per_minute,
    )
    return tool_service.update_tool(db, actor, tool_id, payload)
