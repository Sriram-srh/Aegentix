"""Execution history and session queries (strictly scoped to the authenticated user)."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import NotFoundError
from app.models.approval import ApprovalRequest
from app.models.enums import ExecutionStatus
from app.models.execution import AgentExecution
from app.models.session import AgentSession
from app.schemas.agent import ExecutionDetail, ExecutionSummary, SessionOut
from app.services.serializers import execution_to_detail, execution_to_summary


def list_executions(
    db: Session,
    user_id: int,
    *,
    page: int,
    page_size: int,
    status: ExecutionStatus | None = None,
    session_id: int | None = None,
) -> tuple[list[ExecutionSummary], int]:
    stmt = select(AgentExecution).where(AgentExecution.user_id == user_id)
    if status is not None:
        stmt = stmt.where(AgentExecution.execution_status == status)
    if session_id is not None:
        stmt = stmt.where(AgentExecution.session_id == session_id)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(
            stmt.order_by(AgentExecution.started_at.desc(), AgentExecution.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return [execution_to_summary(row) for row in rows], total


def get_execution_detail(db: Session, user_id: int, execution_id: int) -> ExecutionDetail:
    row = (
        db.execute(
            select(AgentExecution)
            .where(AgentExecution.id == execution_id, AgentExecution.user_id == user_id)
            .options(
                selectinload(AgentExecution.tool_executions),
                selectinload(AgentExecution.approvals).selectinload(ApprovalRequest.requester),
                selectinload(AgentExecution.approvals).selectinload(ApprovalRequest.reviewer),
            )
        )
        .scalars()
        .one_or_none()
    )
    # Ownership is part of the query: other users' executions are indistinguishable from missing.
    if row is None:
        raise NotFoundError("The execution was not found.")
    return execution_to_detail(row)


def list_sessions(
    db: Session,
    user_id: int,
    *,
    page: int,
    page_size: int,
) -> tuple[list[SessionOut], int]:
    stmt = select(AgentSession).where(AgentSession.user_id == user_id)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(
            stmt.order_by(AgentSession.updated_at.desc(), AgentSession.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return [SessionOut.model_validate(row) for row in rows], total


def get_session_detail(db: Session, user_id: int, session_id: int) -> SessionOut:
    row = (
        db.execute(select(AgentSession).where(AgentSession.id == session_id, AgentSession.user_id == user_id))
        .scalars()
        .one_or_none()
    )
    if row is None:
        raise NotFoundError("The session was not found.")
    return SessionOut.model_validate(row)
