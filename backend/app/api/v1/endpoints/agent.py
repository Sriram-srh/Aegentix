"""Agent chat, execution history and session endpoints (own data only)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_runtime
from app.core.rate_limit import enforce_limit
from app.core.runtime import Runtime
from app.models.enums import ExecutionStatus
from app.models.user import User
from app.schemas.agent import (
    ChatRequest,
    ChatResponse,
    ExecutionDetail,
    ExecutionSummary,
    SessionOut,
)
from app.schemas.common import Page
from app.services import agent_service, execution_service

router = APIRouter(prefix="/agent", tags=["agent"])


def _pages(total: int, page_size: int) -> int:
    return (total + page_size - 1) // page_size if total > 0 else 0


@router.post("/chat", response_model=ChatResponse)
def chat(
    payload: ChatRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    runtime: Runtime = Depends(get_runtime),
) -> ChatResponse:
    enforce_limit(
        request,
        "agent",
        f"user:{current_user.id}",
        runtime.settings.rate_limit_agent_per_minute,
    )
    return agent_service.chat(db, runtime, current_user, payload)


@router.get("/executions", response_model=Page[ExecutionSummary])
def list_executions(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: ExecutionStatus | None = Query(default=None),
    session_id: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Page[ExecutionSummary]:
    rows, total = execution_service.list_executions(
        db,
        current_user.id,
        page=page,
        page_size=page_size,
        status=status,
        session_id=session_id,
    )
    return Page[ExecutionSummary](
        items=rows, total=total, page=page, page_size=page_size, pages=_pages(total, page_size)
    )


@router.get("/executions/{execution_id}", response_model=ExecutionDetail)
def get_execution(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionDetail:
    return execution_service.get_execution_detail(db, current_user.id, execution_id)


@router.get("/sessions", response_model=Page[SessionOut])
def list_sessions(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Page[SessionOut]:
    rows, total = execution_service.list_sessions(db, current_user.id, page=page, page_size=page_size)
    return Page[SessionOut](
        items=rows, total=total, page=page, page_size=page_size, pages=_pages(total, page_size)
    )


@router.get("/sessions/{session_id}", response_model=SessionOut)
def get_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> SessionOut:
    return execution_service.get_session_detail(db, current_user.id, session_id)
