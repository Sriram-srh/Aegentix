"""Agent chat orchestration: input guardrails, execution records and graph runs."""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.graph import FINAL_STATUS_TO_EXECUTION
from app.agents.state import AgentState
from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.exceptions import NotFoundError
from app.core.runtime import Runtime
from app.core.time import utcnow
from app.guardrails.input_validator import check_agent_input
from app.models.approval import ApprovalRequest
from app.models.enums import ApprovalStatus, AuditOutcome, ExecutionStatus
from app.models.execution import AgentExecution
from app.models.session import AgentSession
from app.models.user import User
from app.schemas.agent import ChatRequest, ChatResponse
from app.services.serializers import approval_to_out

logger = logging.getLogger("aegentix.agent.service")

_TERMINAL_AUDIT: dict[ExecutionStatus, tuple[AuditEvent, AuditOutcome]] = {
    ExecutionStatus.COMPLETED: (AuditEvent.AGENT_EXECUTION_COMPLETED, AuditOutcome.SUCCESS),
    ExecutionStatus.BLOCKED: (AuditEvent.AGENT_EXECUTION_BLOCKED, AuditOutcome.DENIED),
    ExecutionStatus.FAILED: (AuditEvent.AGENT_EXECUTION_FAILED, AuditOutcome.FAILURE),
    ExecutionStatus.REJECTED: (AuditEvent.AGENT_EXECUTION_REJECTED, AuditOutcome.INFO),
    ExecutionStatus.EXPIRED: (AuditEvent.AGENT_EXECUTION_EXPIRED, AuditOutcome.FAILURE),
}

SAFE_GENERIC_AGENT_ERROR = (
    "The request could not be completed because of an internal error. No further action was taken."
)


def _load_session(db: Session, user_id: int, session_id: int | None, first_message: str) -> AgentSession:
    if session_id is not None:
        session = (
            db.execute(
                select(AgentSession).where(AgentSession.id == session_id, AgentSession.user_id == user_id)
            )
            .scalars()
            .one_or_none()
        )
        if session is None:
            raise NotFoundError("The session was not found.")
        return session
    title = " ".join(first_message.split())[:60] or "New chat"
    session = AgentSession(user_id=user_id, session_name=title, status="ACTIVE")
    db.add(session)
    db.flush()
    return session


def _recent_history(
    db: Session, user_id: int, session_id: int, exclude_execution_id: int
) -> list[dict[str, str]]:
    rows = (
        db.execute(
            select(AgentExecution)
            .where(
                AgentExecution.user_id == user_id,
                AgentExecution.session_id == session_id,
                AgentExecution.id != exclude_execution_id,
                AgentExecution.execution_status == ExecutionStatus.COMPLETED,
                AgentExecution.response.is_not(None),
            )
            .order_by(AgentExecution.id.desc())
            .limit(3)
        )
        .scalars()
        .all()
    )
    return [{"request": row.request[:600], "response": (row.response or "")[:1200]} for row in reversed(rows)]


def _latest_approval(db: Session, execution_id: int) -> ApprovalRequest | None:
    return (
        db.execute(
            select(ApprovalRequest)
            .where(ApprovalRequest.execution_id == execution_id)
            .order_by(ApprovalRequest.id.desc())
            .limit(1)
        )
        .scalars()
        .one_or_none()
    )


def chat(db: Session, runtime: Runtime, user: User, payload: ChatRequest) -> ChatResponse:
    """Process one agent chat request. The HTTP request never executes a tool directly."""
    settings = runtime.settings
    raw_request = payload.message.strip()
    session = _load_session(db, user.id, payload.session_id, raw_request)
    execution = AgentExecution(
        session_id=session.id,
        user_id=user.id,
        request=raw_request[: settings.chat_request_max_chars + 100],
        execution_status=ExecutionStatus.RUNNING,
    )
    db.add(execution)
    db.flush()
    execution_id = execution.id
    session_id = session.id
    write_audit(
        db,
        AuditEvent.AGENT_EXECUTION_STARTED,
        user_id=user.id,
        execution_id=execution_id,
        outcome=AuditOutcome.INFO,
        resource_type="execution",
        resource_id=str(execution_id),
        details={
            "session_id": session_id,
            "request": raw_request[:1000],
            "role": user.role.value if user.role else None,
        },
    )
    db.commit()

    # ------------------------------------------------ deterministic input guardrail
    check = check_agent_input(raw_request, max_chars=settings.chat_request_max_chars)
    if not check.allowed:
        with _runtime_session(runtime) as db2:
            row = db2.get(AgentExecution, execution_id)
            if row is not None:
                row.execution_status = ExecutionStatus.BLOCKED
                row.response = check.message
                row.error_code = check.code
                row.completed_at = utcnow()
                write_audit(
                    db2,
                    AuditEvent.INPUT_GUARDRAIL_BLOCKED,
                    user_id=user.id,
                    execution_id=execution_id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="execution",
                    resource_id=str(execution_id),
                    details={"code": check.code, "categories": check.categories},
                )
                write_audit(
                    db2,
                    AuditEvent.AGENT_EXECUTION_BLOCKED,
                    user_id=user.id,
                    execution_id=execution_id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="execution",
                    resource_id=str(execution_id),
                    details={"code": check.code, "stage": "input_guardrail"},
                )
                db2.commit()
                db2.refresh(row)
                approval = _latest_approval(db2, execution_id)
                return ChatResponse(
                    execution_id=row.id,
                    session_id=row.session_id,
                    status=row.execution_status,
                    response=row.response,
                    error_code=row.error_code,
                    approval=approval_to_out(approval) if approval is not None else None,
                )
        return ChatResponse(
            execution_id=execution_id,
            session_id=session_id,
            status=ExecutionStatus.BLOCKED,
            response=check.message,
            error_code=check.code,
        )

    # Normalize the persisted request to the screened text and load light session history.
    with _runtime_session(runtime) as db2:
        row = db2.get(AgentExecution, execution_id)
        if row is not None:
            row.request = check.normalized
        history = _recent_history(db2, user.id, session_id, execution_id)
        db2.commit()

    initial_state: AgentState = {
        "execution_id": execution_id,
        "session_id": session_id,
        "user_id": user.id,
        "user_role": user.role.value,
        "user_request": check.normalized,
        "history": history,
        "iteration": 0,
        "recovery_attempts": 0,
        "proposed_tool": None,
        "policy_outcome": None,
        "policy_code": None,
        "policy_message": None,
        "validated_arguments": None,
        "risk_level": None,
        "required_permission": None,
        "approval_required": False,
        "approval_id": None,
        "target_resource": None,
        "approval_reason": None,
        "resume_payload": None,
        "approval_authorized": False,
        "steps": [],
        "last_tool_result": None,
        "response": None,
        "final_status": None,
        "error_code": None,
    }

    try:
        result: dict[str, Any] = runtime.agent_runner.start(execution_id, initial_state)
    except Exception:
        logger.exception("Agent graph invocation failed for execution %s", execution_id)
        return _fail_execution(
            runtime,
            execution_id,
            code="AGENT_EXECUTION_ERROR",
            response=SAFE_GENERIC_AGENT_ERROR,
            mark_pending_approval_failed=True,
        )

    if result.get("final_status") == "PENDING_APPROVAL" and not result.get("__interrupt__"):
        return _fail_execution(
            runtime,
            execution_id,
            code="APPROVAL_PAUSE_FAILED",
            response="The approval workflow could not be paused safely, so the action was not performed.",
            mark_pending_approval_failed=True,
        )
    return finalize_result(runtime, execution_id, result)


def _runtime_session(runtime: Runtime):  # type: ignore[no-untyped-def]
    from app.core.database import session_scope

    return session_scope(runtime.session_factory)


def finalize_result(runtime: Runtime, execution_id: int, state: dict[str, Any]) -> ChatResponse:
    """Persist the terminal (or pending-approval) state returned by the graph."""
    raw_status = state.get("final_status")
    response = state.get("response")
    error_code = state.get("error_code")
    with _runtime_session(runtime) as db:
        execution = db.get(AgentExecution, execution_id)
        if execution is None:  # pragma: no cover - defensive
            return ChatResponse(
                execution_id=execution_id,
                session_id=0,
                status=ExecutionStatus.FAILED,
                response=SAFE_GENERIC_AGENT_ERROR,
                error_code="EXECUTION_NOT_FOUND",
            )
        approval = _latest_approval(db, execution_id)

        if raw_status == "PENDING_APPROVAL":
            if (
                approval is None
                or approval.status != ApprovalStatus.PENDING
                or approval.execution_id != execution_id
            ):
                execution.execution_status = ExecutionStatus.FAILED
                execution.error_code = "APPROVAL_STATE_INVALID"
                execution.response = "The approval request was not found, so the action was not performed."
                execution.completed_at = utcnow()
                write_audit(
                    db,
                    AuditEvent.AGENT_EXECUTION_FAILED,
                    user_id=execution.user_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    details={"code": execution.error_code},
                )
                db.commit()
            else:
                execution.execution_status = ExecutionStatus.PENDING_APPROVAL
                execution.response = response or execution.response
                execution.error_code = None
                db.commit()
                db.refresh(execution)
                db.refresh(approval)
                return ChatResponse(
                    execution_id=execution.id,
                    session_id=execution.session_id,
                    status=execution.execution_status,
                    response=execution.response,
                    error_code=execution.error_code,
                    approval=approval_to_out(approval),
                )

        status = FINAL_STATUS_TO_EXECUTION.get(str(raw_status), ExecutionStatus.FAILED)
        if status == ExecutionStatus.PENDING_APPROVAL:
            status = ExecutionStatus.FAILED
            error_code = "WORKFLOW_STATE_INVALID"
            response = SAFE_GENERIC_AGENT_ERROR
        if status == ExecutionStatus.COMPLETED and not response:
            status = ExecutionStatus.FAILED
            error_code = "INVALID_AGENT_OUTPUT"
            response = "The agent did not produce a usable response."
        if not response:
            response = SAFE_GENERIC_AGENT_ERROR

        execution.execution_status = status
        execution.response = response
        execution.error_code = error_code
        execution.completed_at = execution.completed_at or utcnow()
        event, outcome = _TERMINAL_AUDIT.get(
            status, (AuditEvent.AGENT_EXECUTION_FAILED, AuditOutcome.FAILURE)
        )
        write_audit(
            db,
            event,
            user_id=execution.user_id,
            execution_id=execution.id,
            outcome=outcome,
            resource_type="execution",
            resource_id=str(execution.id),
            details={"status": status.value, "error_code": error_code},
        )
        db.commit()
        db.refresh(execution)
        return ChatResponse(
            execution_id=execution.id,
            session_id=execution.session_id,
            status=execution.execution_status,
            response=execution.response,
            error_code=execution.error_code,
            approval=approval_to_out(approval) if approval is not None else None,
        )


def _fail_execution(
    runtime: Runtime,
    execution_id: int,
    *,
    code: str,
    response: str,
    mark_pending_approval_failed: bool = False,
) -> ChatResponse:
    """Record an explicit failure. Failed executions are never reported as successful."""
    with _runtime_session(runtime) as db:
        execution = db.get(AgentExecution, execution_id)
        if execution is None:  # pragma: no cover - defensive
            return ChatResponse(
                execution_id=execution_id,
                session_id=0,
                status=ExecutionStatus.FAILED,
                response=SAFE_GENERIC_AGENT_ERROR,
                error_code=code,
            )
        approval = _latest_approval(db, execution_id)
        if (
            mark_pending_approval_failed
            and approval is not None
            and approval.status == ApprovalStatus.PENDING
        ):
            approval.status = ApprovalStatus.FAILED
            write_audit(
                db,
                AuditEvent.APPROVAL_EXECUTION_FAILED,
                user_id=execution.user_id,
                execution_id=execution_id,
                outcome=AuditOutcome.FAILURE,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "code": code, "stage": "workflow_failure"},
            )
        if execution.execution_status in {
            ExecutionStatus.COMPLETED,
            ExecutionStatus.REJECTED,
            ExecutionStatus.EXPIRED,
        }:
            db.commit()
            return ChatResponse(
                execution_id=execution.id,
                session_id=execution.session_id,
                status=execution.execution_status,
                response=execution.response,
                error_code=execution.error_code,
                approval=approval_to_out(approval) if approval is not None else None,
            )
        execution.execution_status = ExecutionStatus.FAILED
        execution.response = response
        execution.error_code = code
        execution.completed_at = execution.completed_at or utcnow()
        write_audit(
            db,
            AuditEvent.AGENT_EXECUTION_FAILED,
            user_id=execution.user_id,
            execution_id=execution.id,
            outcome=AuditOutcome.FAILURE,
            resource_type="execution",
            resource_id=str(execution.id),
            details={"code": code, "stage": "workflow_exception"},
        )
        db.commit()
        db.refresh(execution)
        return ChatResponse(
            execution_id=execution.id,
            session_id=execution.session_id,
            status=execution.execution_status,
            response=execution.response,
            error_code=execution.error_code,
            approval=approval_to_out(approval) if approval is not None else None,
        )


def resume_execution(runtime: Runtime, execution_id: int, resume_payload: dict[str, Any]) -> None:
    """Resume a paused workflow after an approval decision and persist the outcome."""
    try:
        result = runtime.agent_runner.resume(execution_id, resume_payload)
    except Exception:
        logger.exception("Failed to resume agent workflow for execution %s", execution_id)
        _handle_resume_failure(runtime, execution_id)
        return
    if result.get("final_status") == "PENDING_APPROVAL" or result.get("__interrupt__"):
        _fail_resume(
            runtime,
            execution_id,
            "UNEXPECTED_INTERRUPT",
            "The workflow stopped unexpectedly and was marked as failed.",
        )
        return
    try:
        finalize_result(runtime, execution_id, result)
    except Exception:
        logger.exception("Failed to persist resumed workflow result for execution %s", execution_id)
        _handle_resume_failure(runtime, execution_id)


def _handle_resume_failure(runtime: Runtime, execution_id: int) -> None:
    with _runtime_session(runtime) as db:
        execution = db.get(AgentExecution, execution_id)
        if execution is None:
            return
        approval = _latest_approval(db, execution_id)
        if approval is not None and approval.status == ApprovalStatus.REJECTED:
            # Rejection is already terminal and must remain recorded as rejected.
            if execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
                execution.execution_status = ExecutionStatus.REJECTED
                execution.response = "The action was rejected by a reviewer and was not executed."
                execution.error_code = "APPROVAL_REJECTED"
                execution.completed_at = execution.completed_at or utcnow()
                write_audit(
                    db,
                    AuditEvent.AGENT_EXECUTION_REJECTED,
                    user_id=execution.user_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.INFO,
                    details={"approval_id": approval.id},
                )
            db.commit()
            return
        if approval is not None and approval.status == ApprovalStatus.EXPIRED:
            if execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
                execution.execution_status = ExecutionStatus.EXPIRED
                execution.response = "The approval request expired, so the action was not executed."
                execution.error_code = "APPROVAL_EXPIRED"
                execution.completed_at = execution.completed_at or utcnow()
                write_audit(
                    db,
                    AuditEvent.AGENT_EXECUTION_EXPIRED,
                    user_id=execution.user_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    details={"approval_id": approval.id},
                )
            db.commit()
            return
        if approval is not None and approval.status == ApprovalStatus.APPROVED:
            approval.status = ApprovalStatus.FAILED
            write_audit(
                db,
                AuditEvent.APPROVAL_EXECUTION_FAILED,
                user_id=execution.user_id,
                execution_id=execution.id,
                outcome=AuditOutcome.FAILURE,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "code": "WORKFLOW_RESUME_FAILED"},
            )
        if execution.execution_status not in {
            ExecutionStatus.COMPLETED,
            ExecutionStatus.REJECTED,
            ExecutionStatus.EXPIRED,
        }:
            execution.execution_status = ExecutionStatus.FAILED
            execution.response = "The workflow could not be resumed safely, so the action was not executed."
            execution.error_code = "WORKFLOW_RESUME_FAILED"
            execution.completed_at = execution.completed_at or utcnow()
            write_audit(
                db,
                AuditEvent.AGENT_EXECUTION_FAILED,
                user_id=execution.user_id,
                execution_id=execution.id,
                outcome=AuditOutcome.FAILURE,
                details={"code": "WORKFLOW_RESUME_FAILED"},
            )
        db.commit()


def _fail_resume(runtime: Runtime, execution_id: int, code: str, response: str) -> None:
    with _runtime_session(runtime) as db:
        execution = db.get(AgentExecution, execution_id)
        if execution is None:
            return
        approval = _latest_approval(db, execution_id)
        if approval is not None and approval.status == ApprovalStatus.APPROVED:
            approval.status = ApprovalStatus.FAILED
        if execution.execution_status not in {
            ExecutionStatus.COMPLETED,
            ExecutionStatus.REJECTED,
            ExecutionStatus.EXPIRED,
        }:
            execution.execution_status = ExecutionStatus.FAILED
            execution.response = response
            execution.error_code = code
            execution.completed_at = execution.completed_at or utcnow()
            write_audit(
                db,
                AuditEvent.AGENT_EXECUTION_FAILED,
                user_id=execution.user_id,
                execution_id=execution.id,
                outcome=AuditOutcome.FAILURE,
                details={"code": code},
            )
        db.commit()


def count_executions_by_status(db: Session, user_id: int) -> dict[ExecutionStatus, int]:
    rows = db.execute(
        select(AgentExecution.execution_status, func.count())
        .where(AgentExecution.user_id == user_id)
        .group_by(AgentExecution.execution_status)
    ).all()
    return {status: int(count) for status, count in rows}
