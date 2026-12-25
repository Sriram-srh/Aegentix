"""Human-in-the-loop approval services.

Reviewer decisions are recorded under a row lock, bound to the exact payload
hash, and only then is the paused LangGraph workflow resumed. Execution-time
revalidation and idempotency live in the tool executor.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.approvals.state_machine import can_transition
from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from app.core.permissions import Permission, has_permission
from app.core.rate_limit import RateLimitError  # noqa: F401  (re-exported for callers)
from app.core.runtime import Runtime
from app.core.time import utcnow
from app.guardrails.permission_checker import role_can_review_approvals
from app.guardrails.policy_engine import recompute_payload_hash
from app.models.approval import ApprovalRequest
from app.models.enums import ApprovalStatus, AuditOutcome, ExecutionStatus
from app.models.execution import AgentExecution
from app.models.user import User
from app.schemas.approval import ApprovalDecisionResponse, ApprovalOut
from app.services.serializers import approval_to_out

logger = logging.getLogger("aegentix.approvals")


def _approval_query():  # type: ignore[no-untyped-def]
    return select(ApprovalRequest).options(
        selectinload(ApprovalRequest.requester), selectinload(ApprovalRequest.reviewer)
    )


def _load_approval(db: Session, approval_id: int) -> ApprovalRequest | None:
    return db.execute(_approval_query().where(ApprovalRequest.id == approval_id)).scalars().one_or_none()


def expire_stale_approvals(db: Session, *, now: datetime | None = None) -> int:
    """Expire overdue PENDING or APPROVED requests and audit the expiration.

    Execution-time checks remain mandatory even if this sweep never runs.
    """
    moment = now or utcnow()
    rows = (
        db.execute(
            select(ApprovalRequest)
            .where(
                ApprovalRequest.status.in_([ApprovalStatus.PENDING, ApprovalStatus.APPROVED]),
                ApprovalRequest.expires_at <= moment,
            )
            .with_for_update()
        )
        .scalars()
        .all()
    )
    if not rows:
        db.commit()
        return 0
    try:
        for approval in rows:
            approval.status = ApprovalStatus.EXPIRED
            write_audit(
                db,
                AuditEvent.APPROVAL_EXPIRED,
                user_id=approval.requested_by,
                execution_id=approval.execution_id,
                outcome=AuditOutcome.FAILURE,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "stage": "expiration_sweep"},
            )
            execution = db.get(AgentExecution, approval.execution_id)
            if execution is not None and execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
                execution.execution_status = ExecutionStatus.EXPIRED
                execution.error_code = "APPROVAL_EXPIRED"
                execution.response = (
                    "The approval request expired before it could be reviewed and approved, "
                    "so the action was not executed."
                )
                execution.completed_at = moment
                write_audit(
                    db,
                    AuditEvent.AGENT_EXECUTION_EXPIRED,
                    user_id=execution.user_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    resource_type="execution",
                    resource_id=str(execution.id),
                    details={"approval_id": approval.id},
                )
        db.commit()
        return len(rows)
    except Exception:
        db.rollback()
        raise


def _require_reviewer(actor: User) -> None:
    if not actor.is_active or not role_can_review_approvals(actor.role):
        raise ForbiddenError(
            "Only active ADMIN or OPERATOR users may review approval requests.",
            code="REVIEWER_REQUIRED",
        )


def list_pending_approvals(
    db: Session,
    reviewer: User,
    *,
    page: int,
    page_size: int,
) -> tuple[list[ApprovalOut], int]:
    _require_reviewer(reviewer)
    expire_stale_approvals(db)
    now = utcnow()
    stmt = select(ApprovalRequest).where(
        ApprovalRequest.status == ApprovalStatus.PENDING,
        ApprovalRequest.expires_at > now,
        ApprovalRequest.requested_by != reviewer.id,
    )
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(
            _approval_query()
            .where(
                ApprovalRequest.status == ApprovalStatus.PENDING,
                ApprovalRequest.expires_at > now,
                ApprovalRequest.requested_by != reviewer.id,
            )
            .order_by(ApprovalRequest.expires_at.asc(), ApprovalRequest.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return [approval_to_out(row) for row in rows], total


def get_approval(db: Session, actor: User, approval_id: int) -> ApprovalOut:
    expire_stale_approvals(db)
    approval = _load_approval(db, approval_id)
    if approval is None:
        raise NotFoundError("The approval request was not found.")
    is_own_request = approval.requested_by == actor.id
    can_review = actor.is_active and has_permission(actor.role, Permission.APPROVALS_REVIEW)
    if not (is_own_request or can_review):
        raise ForbiddenError("You are not allowed to view this approval request.")
    return approval_to_out(approval)


def _decision_response(db: Session, approval_id: int) -> ApprovalDecisionResponse:
    db.expire_all()
    approval = _load_approval(db, approval_id)
    if approval is None:  # pragma: no cover - defensive
        raise NotFoundError("The approval request was not found.")
    execution = db.get(AgentExecution, approval.execution_id)
    if execution is None:  # pragma: no cover - defensive
        raise NotFoundError("The execution was not found.")
    return ApprovalDecisionResponse(
        approval=approval_to_out(approval),
        execution_id=execution.id,
        execution_status=execution.execution_status,
        response=execution.response,
    )


def _expire_locked(db: Session, approval: ApprovalRequest, now: datetime) -> None:
    """Expire a locked request, persist and audit it, then caller raises."""
    if can_transition(approval.status, ApprovalStatus.EXPIRED):
        approval.status = ApprovalStatus.EXPIRED
    write_audit(
        db,
        AuditEvent.APPROVAL_EXPIRED,
        user_id=approval.requested_by,
        execution_id=approval.execution_id,
        outcome=AuditOutcome.FAILURE,
        resource_type="approval",
        resource_id=str(approval.id),
        details={"approval_id": approval.id, "stage": "review_endpoint"},
    )
    execution = db.get(AgentExecution, approval.execution_id)
    if execution is not None and execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
        execution.execution_status = ExecutionStatus.EXPIRED
        execution.error_code = "APPROVAL_EXPIRED"
        execution.response = (
            "The approval request expired before a decision was recorded, so the action was not executed."
        )
        execution.completed_at = now
        write_audit(
            db,
            AuditEvent.AGENT_EXECUTION_EXPIRED,
            user_id=execution.user_id,
            execution_id=execution.id,
            outcome=AuditOutcome.FAILURE,
            resource_type="execution",
            resource_id=str(execution.id),
            details={"approval_id": approval.id},
        )
    db.commit()


def approve_approval(
    db: Session, runtime: Runtime, actor: User, approval_id: int
) -> ApprovalDecisionResponse:
    _require_reviewer(actor)
    expire_stale_approvals(db)
    now = utcnow()
    try:
        approval = (
            db.execute(select(ApprovalRequest).where(ApprovalRequest.id == approval_id).with_for_update())
            .scalars()
            .one_or_none()
        )
        if approval is None:
            db.rollback()
            raise NotFoundError("The approval request was not found.")

        # Reload the reviewer under the same transaction to recheck active status and role.
        reviewer = db.get(User, actor.id)
        if reviewer is None or not reviewer.is_active or not role_can_review_approvals(reviewer.role):
            db.rollback()
            raise ForbiddenError(
                "Only active ADMIN or OPERATOR users may approve requests.",
                code="REVIEWER_REQUIRED",
            )

        if approval.requested_by == actor.id:
            write_audit(
                db,
                AuditEvent.PERMISSION_DENIED,
                user_id=actor.id,
                execution_id=approval.execution_id,
                outcome=AuditOutcome.DENIED,
                resource_type="approval",
                resource_id=str(approval.id),
                details={
                    "approval_id": approval.id,
                    "reason": "self_approval_attempt",
                    "stage": "approve_endpoint",
                },
            )
            db.commit()
            raise ForbiddenError("You cannot approve your own request.", code="SELF_APPROVAL_FORBIDDEN")

        if approval.status != ApprovalStatus.PENDING:
            status = approval.status
            db.rollback()
            if status == ApprovalStatus.EXPIRED:
                raise ConflictError(
                    "The approval request has expired and cannot be executed.",
                    code="APPROVAL_EXPIRED",
                )
            if status == ApprovalStatus.REJECTED:
                raise ConflictError(
                    "The approval request was already rejected.", code="APPROVAL_ALREADY_REJECTED"
                )
            if status == ApprovalStatus.APPROVED:
                raise ConflictError(
                    "The approval request was already approved.", code="APPROVAL_ALREADY_APPROVED"
                )
            if status == ApprovalStatus.EXECUTED:
                raise ConflictError(
                    "The approved action was already executed.", code="APPROVAL_ALREADY_EXECUTED"
                )
            raise ConflictError("The approval request is no longer pending.", code="APPROVAL_NOT_PENDING")

        if approval.expires_at <= now:
            _expire_locked(db, approval, now)
            raise ConflictError(
                "The approval request has expired and cannot be executed.",
                code="APPROVAL_EXPIRED",
            )

        execution = db.get(AgentExecution, approval.execution_id)
        if (
            execution is None
            or execution.user_id != approval.requested_by
            or execution.execution_status != ExecutionStatus.PENDING_APPROVAL
        ):
            approval.status = ApprovalStatus.REJECTED
            approval.reviewed_by = reviewer.id
            approval.reviewed_at = now
            write_audit(
                db,
                AuditEvent.APPROVAL_REJECTED,
                user_id=reviewer.id,
                execution_id=approval.execution_id,
                outcome=AuditOutcome.DENIED,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "reason": "execution_state_invalid"},
            )
            if execution is not None and execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
                execution.execution_status = ExecutionStatus.FAILED
                execution.error_code = "APPROVAL_EXECUTION_INVALID"
                execution.response = (
                    "The workflow is no longer waiting for approval, so the action was not executed."
                )
                execution.completed_at = now
            db.commit()
            raise ConflictError(
                "The execution is no longer waiting for approval.", code="APPROVAL_EXECUTION_INVALID"
            )

        stored_payload = approval.action_payload if isinstance(approval.action_payload, dict) else None
        if stored_payload is None or recompute_payload_hash(stored_payload) != approval.payload_hash:
            approval.status = ApprovalStatus.REJECTED
            approval.reviewed_by = reviewer.id
            approval.reviewed_at = now
            execution.execution_status = ExecutionStatus.FAILED
            execution.error_code = "APPROVAL_PAYLOAD_MISMATCH"
            execution.response = (
                "The approval payload failed its integrity check, so the action was not executed."
            )
            execution.completed_at = now
            write_audit(
                db,
                AuditEvent.APPROVAL_PAYLOAD_MISMATCH,
                user_id=reviewer.id,
                execution_id=execution.id,
                outcome=AuditOutcome.DENIED,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "stage": "approval_endpoint"},
            )
            write_audit(
                db,
                AuditEvent.APPROVAL_REJECTED,
                user_id=reviewer.id,
                execution_id=execution.id,
                outcome=AuditOutcome.DENIED,
                resource_type="approval",
                resource_id=str(approval.id),
                details={"approval_id": approval.id, "reason": "payload_integrity_failure"},
            )
            write_audit(
                db,
                AuditEvent.AGENT_EXECUTION_FAILED,
                user_id=execution.user_id,
                execution_id=execution.id,
                outcome=AuditOutcome.FAILURE,
                resource_type="execution",
                resource_id=str(execution.id),
                details={"code": "APPROVAL_PAYLOAD_MISMATCH"},
            )
            db.commit()
            raise ConflictError(
                "The approval payload failed its integrity check and was rejected.",
                code="APPROVAL_PAYLOAD_MISMATCH",
            )

        approval.status = ApprovalStatus.APPROVED
        approval.reviewed_by = reviewer.id
        approval.reviewed_at = now
        write_audit(
            db,
            AuditEvent.APPROVAL_APPROVED,
            user_id=reviewer.id,
            execution_id=approval.execution_id,
            outcome=AuditOutcome.SUCCESS,
            resource_type="approval",
            resource_id=str(approval.id),
            details={
                "approval_id": approval.id,
                "requester_id": approval.requested_by,
                "reviewer_id": reviewer.id,
                "payload_hash": approval.payload_hash,
                "action_type": approval.action_type,
            },
        )
        db.commit()
    except (ConflictError, ForbiddenError, NotFoundError):
        raise
    except Exception:
        db.rollback()
        raise

    # Resume the paused workflow. Execution-time validation and idempotency run inside.
    from app.services import agent_service

    agent_service.resume_execution(
        runtime,
        approval.execution_id,
        {
            "approval_id": approval_id,
            "decision": "approved",
            "reviewer_id": actor.id,
        },
    )
    return _decision_response(db, approval_id)


def reject_approval(db: Session, runtime: Runtime, actor: User, approval_id: int) -> ApprovalDecisionResponse:
    _require_reviewer(actor)
    expire_stale_approvals(db)
    now = utcnow()
    try:
        approval = (
            db.execute(select(ApprovalRequest).where(ApprovalRequest.id == approval_id).with_for_update())
            .scalars()
            .one_or_none()
        )
        if approval is None:
            db.rollback()
            raise NotFoundError("The approval request was not found.")

        reviewer = db.get(User, actor.id)
        if reviewer is None or not reviewer.is_active or not role_can_review_approvals(reviewer.role):
            db.rollback()
            raise ForbiddenError(
                "Only active ADMIN or OPERATOR users may reject requests.",
                code="REVIEWER_REQUIRED",
            )
        if approval.requested_by == actor.id:
            write_audit(
                db,
                AuditEvent.PERMISSION_DENIED,
                user_id=actor.id,
                execution_id=approval.execution_id,
                outcome=AuditOutcome.DENIED,
                resource_type="approval",
                resource_id=str(approval.id),
                details={
                    "approval_id": approval.id,
                    "reason": "self_review_attempt",
                    "stage": "reject_endpoint",
                },
            )
            db.commit()
            raise ForbiddenError("You cannot review your own request.", code="SELF_APPROVAL_FORBIDDEN")
        if approval.status != ApprovalStatus.PENDING:
            status = approval.status
            db.rollback()
            if status == ApprovalStatus.EXPIRED:
                raise ConflictError("The approval request has expired.", code="APPROVAL_EXPIRED")
            if status == ApprovalStatus.REJECTED:
                raise ConflictError(
                    "The approval request was already rejected.", code="APPROVAL_ALREADY_REJECTED"
                )
            if status == ApprovalStatus.EXECUTED or status == ApprovalStatus.APPROVED:
                raise ConflictError(
                    "The approval request has already been approved and cannot be rejected.",
                    code="APPROVAL_ALREADY_APPROVED",
                )
            raise ConflictError("The approval request is no longer pending.", code="APPROVAL_NOT_PENDING")
        if approval.expires_at <= now:
            _expire_locked(db, approval, now)
            raise ConflictError(
                "The approval request has expired and cannot be reviewed.", code="APPROVAL_EXPIRED"
            )

        execution = db.get(AgentExecution, approval.execution_id)
        approval.status = ApprovalStatus.REJECTED
        approval.reviewed_by = reviewer.id
        approval.reviewed_at = now
        write_audit(
            db,
            AuditEvent.APPROVAL_REJECTED,
            user_id=reviewer.id,
            execution_id=approval.execution_id,
            outcome=AuditOutcome.INFO,
            resource_type="approval",
            resource_id=str(approval.id),
            details={
                "approval_id": approval.id,
                "requester_id": approval.requested_by,
                "reviewer_id": reviewer.id,
                "action_type": approval.action_type,
            },
        )
        # Mark the execution rejected in the same transaction so a rejected request can
        # never be mistaken for pending even if resumption is interrupted.
        if execution is not None and execution.execution_status == ExecutionStatus.PENDING_APPROVAL:
            execution.execution_status = ExecutionStatus.REJECTED
            execution.error_code = "APPROVAL_REJECTED"
            execution.response = "The action was rejected by a reviewer and was not executed."
            execution.completed_at = now
            write_audit(
                db,
                AuditEvent.AGENT_EXECUTION_REJECTED,
                user_id=execution.user_id,
                execution_id=execution.id,
                outcome=AuditOutcome.INFO,
                resource_type="execution",
                resource_id=str(execution.id),
                details={"approval_id": approval.id},
            )
        execution_id = approval.execution_id
        db.commit()
    except (ConflictError, ForbiddenError, NotFoundError):
        raise
    except Exception:
        db.rollback()
        raise

    from app.services import agent_service

    agent_service.resume_execution(
        runtime,
        execution_id,
        {
            "approval_id": approval_id,
            "decision": "rejected",
            "reviewer_id": actor.id,
        },
    )
    return _decision_response(db, approval_id)


def ceil_pages(total: int, page_size: int) -> int:
    return math.ceil(total / page_size) if total > 0 else 0
