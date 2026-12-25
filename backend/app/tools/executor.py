"""Secure tool execution service.

Every execution revalidates authorization from the database under a
transaction, enforces idempotency with a unique key, and records structured
results and audit events. Approval-gated tools execute only from the exact
hash-verified payload stored on an APPROVED, unexpired request.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.approvals.state_machine import can_transition
from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.config import Settings
from app.core.database import session_scope
from app.core.permissions import Permission, has_permission
from app.core.time import utcnow
from app.guardrails.output_validator import validate_tool_result_for_display
from app.guardrails.policy_engine import (
    PolicyOutcome,
    evaluate_tool_call,
    recompute_payload_hash,
)
from app.models.approval import ApprovalRequest
from app.models.enums import (
    ApprovalStatus,
    AuditOutcome,
    ExecutionStatus,
    RiskLevel,
    ToolExecutionStatus,
)
from app.models.execution import AgentExecution
from app.models.tool import ToolRegistry
from app.models.tool_execution import ToolExecution
from app.models.user import User
from app.tools.base import ToolArgumentError, ToolContext, ToolExecutionError
from app.tools.registry import get_tool

logger = logging.getLogger("aegentix.tools.executor")


@dataclass
class ToolExecutionOutcome:
    ok: bool
    status: ToolExecutionStatus
    tool_execution_id: int | None = None
    result: dict[str, Any] | None = None
    error_code: str | None = None
    error_message: str | None = None


def _existing_outcome(row: ToolExecution) -> ToolExecutionOutcome:
    if row.status == ToolExecutionStatus.EXECUTED:
        return ToolExecutionOutcome(
            ok=True,
            status=row.status,
            tool_execution_id=row.id,
            result=row.result,
        )
    return ToolExecutionOutcome(
        ok=False,
        status=row.status,
        tool_execution_id=row.id,
        error_code=row.error_code or "TOOL_EXECUTION_FAILED",
        error_message=row.error_message or "The operation could not be completed.",
    )


class ToolExecutor:
    """Backend-only tool invocation gateway."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    # ------------------------------------------------------------------ helpers
    def _get_registry(self, db: Session, tool_name: str | None) -> ToolRegistry | None:
        if not tool_name or len(tool_name) > 64:
            return None
        return (
            db.execute(select(ToolRegistry).where(ToolRegistry.tool_name == tool_name))
            .scalars()
            .one_or_none()
        )

    def _record_denied(
        self,
        db: Session,
        *,
        execution: AgentExecution,
        tool_name: str,
        arguments: Any,
        idempotency_key: str,
        risk_level: RiskLevel,
        requires_approval: bool,
        code: str,
        message: str,
        approval_id: int | None = None,
    ) -> ToolExecutionOutcome:
        row = ToolExecution(
            execution_id=execution.id,
            approval_id=approval_id,
            tool_name=(tool_name or "unknown")[:64],
            arguments=arguments if isinstance(arguments, dict) else {"raw": str(arguments)[:500]},
            result=None,
            status=ToolExecutionStatus.DENIED,
            risk_level=risk_level,
            requires_approval=requires_approval,
            idempotency_key=idempotency_key,
            error_code=code,
            error_message=message,
            completed_at=utcnow(),
        )
        db.add(row)
        db.flush()
        write_audit(
            db,
            AuditEvent.POLICY_DECISION,
            user_id=execution.user_id,
            execution_id=execution.id,
            outcome=AuditOutcome.DENIED,
            resource_type="tool",
            resource_id=tool_name,
            details={"decision": "DENY", "code": code, "reason": "execution_time_revalidation"},
        )
        write_audit(
            db,
            AuditEvent.TOOL_EXECUTION_FAILED,
            user_id=execution.user_id,
            execution_id=execution.id,
            outcome=AuditOutcome.DENIED,
            resource_type="tool",
            resource_id=tool_name,
            details={"code": code, "stage": "authorization", "approval_id": approval_id},
        )
        return ToolExecutionOutcome(
            ok=False,
            status=ToolExecutionStatus.DENIED,
            tool_execution_id=row.id,
            error_code=code,
            error_message=message,
        )

    def _run_tool_in_savepoint(
        self,
        db: Session,
        tool: Any,
        ctx: ToolContext,
        validated_args: Any,
    ) -> dict[str, Any]:
        """Run a tool inside a savepoint so failures cannot leave partial data."""
        savepoint = db.begin_nested()
        try:
            result = tool.run(ctx, validated_args)
            validated_result = validate_tool_result_for_display(tool.name, result)
            savepoint.commit()
            return validated_result
        except Exception:
            savepoint.rollback()
            raise

    # ------------------------------------------------------- normal execution
    def execute_without_approval(
        self,
        session_factory: sessionmaker[Session],
        *,
        execution_id: int,
        user_id: int,
        tool_name: str,
        arguments: dict[str, Any],
        idempotency_key: str,
    ) -> ToolExecutionOutcome:
        """Independently authorize and execute a non-approval tool exactly once."""
        with session_scope(session_factory) as db:
            execution = db.get(AgentExecution, execution_id)
            user = db.get(User, user_id)
            if execution is None or user is None or execution.user_id != user_id:
                return ToolExecutionOutcome(
                    ok=False,
                    status=ToolExecutionStatus.DENIED,
                    error_code="EXECUTION_NOT_FOUND",
                    error_message="The execution could not be found.",
                )

            existing = (
                db.execute(select(ToolExecution).where(ToolExecution.idempotency_key == idempotency_key))
                .scalars()
                .one_or_none()
            )
            if existing is not None:
                return _existing_outcome(existing)

            row = self._get_registry(db, tool_name)
            tool = get_tool(tool_name)
            decision = evaluate_tool_call(
                tool_name=tool_name,
                raw_arguments=arguments,
                user_role=user.role,
                registry_row=row,
            )
            base_risk = decision.risk_level

            if not user.is_active:
                return self._record_denied(
                    db,
                    execution=execution,
                    tool_name=tool_name,
                    arguments=arguments,
                    idempotency_key=idempotency_key,
                    risk_level=base_risk,
                    requires_approval=decision.approval_required,
                    code="USER_INACTIVE",
                    message="The account is inactive.",
                )
            if not isinstance(execution.execution_status, ExecutionStatus) or (
                execution.execution_status != ExecutionStatus.RUNNING
            ):
                return self._record_denied(
                    db,
                    execution=execution,
                    tool_name=tool_name,
                    arguments=arguments,
                    idempotency_key=idempotency_key,
                    risk_level=base_risk,
                    requires_approval=decision.approval_required,
                    code="EXECUTION_NOT_RUNNING",
                    message="The execution is not in a runnable state.",
                )
            if decision.outcome == PolicyOutcome.REQUIRE_APPROVAL:
                return self._record_denied(
                    db,
                    execution=execution,
                    tool_name=tool_name,
                    arguments=arguments,
                    idempotency_key=idempotency_key,
                    risk_level=base_risk,
                    requires_approval=True,
                    code="APPROVAL_REQUIRED",
                    message="This action requires human approval before execution.",
                )
            if decision.outcome != PolicyOutcome.ALLOW or tool is None:
                return self._record_denied(
                    db,
                    execution=execution,
                    tool_name=tool_name,
                    arguments=arguments,
                    idempotency_key=idempotency_key,
                    risk_level=base_risk,
                    requires_approval=decision.approval_required,
                    code=decision.code,
                    message=decision.message,
                )

            try:
                validated = tool.validate_arguments(decision.validated_arguments or {})
            except ToolArgumentError:
                return self._record_denied(
                    db,
                    execution=execution,
                    tool_name=tool_name,
                    arguments=arguments,
                    idempotency_key=idempotency_key,
                    risk_level=base_risk,
                    requires_approval=False,
                    code="INVALID_TOOL_ARGUMENTS",
                    message="The proposed tool arguments were invalid.",
                )

            row_exec = ToolExecution(
                execution_id=execution.id,
                tool_name=tool_name,
                arguments=validated.model_dump(mode="json"),
                status=ToolExecutionStatus.EXECUTING,
                risk_level=base_risk,
                requires_approval=False,
                idempotency_key=idempotency_key,
            )
            db.add(row_exec)
            db.flush()
            write_audit(
                db,
                AuditEvent.TOOL_INVOKED,
                user_id=user.id,
                execution_id=execution.id,
                outcome=AuditOutcome.INFO,
                resource_type="tool",
                resource_id=tool_name,
                details={"tool_execution_id": row_exec.id, "risk_level": base_risk.value},
            )

            ctx = ToolContext(
                db=db,
                settings=self._settings,
                user_id=user.id,
                role=user.role.value,
                execution_id=execution.id,
            )
            try:
                result = self._run_tool_in_savepoint(db, tool, ctx, validated)
            except ToolExecutionError as exc:
                return self._mark_failed(
                    db, row_exec, exc.code, exc.message, user_id=user.id, execution_id=execution.id
                )
            except Exception:
                logger.exception("Unexpected tool failure in execution %s", execution.id)
                return self._mark_failed(
                    db,
                    row_exec,
                    "TOOL_EXECUTION_ERROR",
                    "The operation could not be completed.",
                    user_id=user.id,
                    execution_id=execution.id,
                )

            row_exec.status = ToolExecutionStatus.EXECUTED
            row_exec.result = result
            row_exec.completed_at = utcnow()
            db.flush()
            write_audit(
                db,
                AuditEvent.TOOL_EXECUTED,
                user_id=user.id,
                execution_id=execution.id,
                outcome=AuditOutcome.SUCCESS,
                resource_type="tool",
                resource_id=tool_name,
                details={"tool_execution_id": row_exec.id, "risk_level": base_risk.value},
            )
            return ToolExecutionOutcome(
                ok=True,
                status=ToolExecutionStatus.EXECUTED,
                tool_execution_id=row_exec.id,
                result=result,
            )

    def _mark_failed(
        self,
        db: Session,
        row_exec: ToolExecution,
        code: str,
        message: str,
        *,
        user_id: int,
        execution_id: int,
        approval_id: int | None = None,
    ) -> ToolExecutionOutcome:
        row_exec.status = ToolExecutionStatus.FAILED
        row_exec.error_code = code
        row_exec.error_message = message[:512]
        row_exec.completed_at = utcnow()
        db.flush()
        write_audit(
            db,
            AuditEvent.TOOL_EXECUTION_FAILED,
            user_id=user_id,
            execution_id=execution_id,
            outcome=AuditOutcome.FAILURE,
            resource_type="tool",
            resource_id=row_exec.tool_name,
            details={
                "tool_execution_id": row_exec.id,
                "code": code,
                "approval_id": approval_id if approval_id is not None else row_exec.approval_id,
            },
        )
        return ToolExecutionOutcome(
            ok=False,
            status=ToolExecutionStatus.FAILED,
            tool_execution_id=row_exec.id,
            error_code=code,
            error_message=message,
        )

    # ----------------------------------------------------- approved execution
    def execute_approved(
        self,
        session_factory: sessionmaker[Session],
        *,
        execution_id: int,
        user_id: int,
        approval_id: int,
    ) -> ToolExecutionOutcome:
        """Revalidate and execute an approved action exactly once."""
        idempotency_key = f"approval:{approval_id}"
        with session_scope(session_factory) as db:
            approval = (
                db.execute(select(ApprovalRequest).where(ApprovalRequest.id == approval_id).with_for_update())
                .scalars()
                .one_or_none()
            )
            if approval is None:
                return ToolExecutionOutcome(
                    ok=False,
                    status=ToolExecutionStatus.FAILED,
                    error_code="APPROVAL_NOT_FOUND",
                    error_message="The approval request could not be found.",
                )
            execution = db.get(AgentExecution, approval.execution_id)
            requester = db.get(User, approval.requested_by)
            now = utcnow()

            def fail_approval(
                code: str,
                message: str,
                *,
                status: ApprovalStatus = ApprovalStatus.FAILED,
                tool_row: ToolExecution | None = None,
                tool_status: ToolExecutionStatus = ToolExecutionStatus.FAILED,
            ) -> ToolExecutionOutcome:
                if approval.status != ApprovalStatus.EXECUTED and can_transition(approval.status, status):
                    approval.status = status
                if tool_row is None:
                    tool_row = (
                        db.execute(
                            select(ToolExecution).where(ToolExecution.idempotency_key == idempotency_key)
                        )
                        .scalars()
                        .one_or_none()
                    )
                if tool_row is None:
                    payload = approval.action_payload if isinstance(approval.action_payload, dict) else {}
                    raw_args = payload.get("arguments") if isinstance(payload.get("arguments"), dict) else {}
                    tool_row = ToolExecution(
                        execution_id=approval.execution_id,
                        approval_id=approval.id,
                        tool_name=str(payload.get("tool_name") or approval.action_type)[:64],
                        arguments=raw_args,
                        status=tool_status,
                        risk_level=approval.risk_level,
                        requires_approval=True,
                        idempotency_key=idempotency_key,
                        error_code=code,
                        error_message=message[:512],
                        completed_at=now,
                    )
                    db.add(tool_row)
                else:
                    tool_row.status = tool_status
                    tool_row.error_code = code
                    tool_row.error_message = message[:512]
                    tool_row.completed_at = now
                db.flush()
                write_audit(
                    db,
                    AuditEvent.APPROVAL_EXECUTION_FAILED,
                    user_id=approval.requested_by,
                    execution_id=approval.execution_id,
                    outcome=AuditOutcome.FAILURE,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"code": code, "approval_id": approval.id, "tool": tool_row.tool_name},
                )
                return ToolExecutionOutcome(
                    ok=False,
                    status=tool_status,
                    tool_execution_id=tool_row.id,
                    error_code=code,
                    error_message=message,
                )

            # Idempotent replay: an already-executed approved action returns its stored result.
            existing = (
                db.execute(select(ToolExecution).where(ToolExecution.idempotency_key == idempotency_key))
                .scalars()
                .one_or_none()
            )
            if existing is not None:
                if existing.status == ToolExecutionStatus.EXECUTED:
                    return _existing_outcome(existing)
                # A stored failed/expired attempt is terminal and must never be retried.
                return _existing_outcome(existing)

            if execution is None or execution.user_id != approval.requested_by:
                return fail_approval(
                    "APPROVAL_EXECUTION_MISMATCH",
                    "The approval is not bound to this execution.",
                    status=ApprovalStatus.FAILED,
                )
            if execution.id != execution_id or approval.requested_by != user_id:
                return fail_approval(
                    "APPROVAL_CONTEXT_MISMATCH",
                    "The approval does not match the requesting user or execution.",
                    status=ApprovalStatus.FAILED,
                )
            if approval.status == ApprovalStatus.EXPIRED:
                return fail_approval(
                    "APPROVAL_EXPIRED",
                    "The approval request has expired and cannot be executed.",
                    status=ApprovalStatus.EXPIRED,
                    tool_status=ToolExecutionStatus.EXPIRED,
                )
            if approval.status != ApprovalStatus.APPROVED:
                return fail_approval(
                    "APPROVAL_NOT_APPROVED",
                    "Only an approved request can be executed.",
                    status=approval.status
                    if approval.status in {ApprovalStatus.PENDING, ApprovalStatus.REJECTED}
                    else ApprovalStatus.FAILED,
                    tool_status=ToolExecutionStatus.DENIED,
                )

            # Validity window is checked again under the execution transaction.
            expires_at = approval.expires_at
            if expires_at.tzinfo is None:
                from datetime import UTC

                expires_at = expires_at.replace(tzinfo=UTC)
            if expires_at <= now:
                approval.status = ApprovalStatus.EXPIRED
                db.flush()
                write_audit(
                    db,
                    AuditEvent.APPROVAL_EXPIRED,
                    user_id=approval.requested_by,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"expired_at_execution": True, "approval_id": approval.id},
                )
                return fail_approval(
                    "APPROVAL_EXPIRED",
                    "The approval request has expired and cannot be executed.",
                    status=ApprovalStatus.EXPIRED,
                    tool_status=ToolExecutionStatus.EXPIRED,
                )

            # Immutable payload integrity: stored payload must match its approved hash.
            stored_payload = approval.action_payload if isinstance(approval.action_payload, dict) else None
            if stored_payload is None or recompute_payload_hash(stored_payload) != approval.payload_hash:
                write_audit(
                    db,
                    AuditEvent.APPROVAL_PAYLOAD_MISMATCH,
                    user_id=approval.requested_by,
                    execution_id=execution.id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"stage": "execution_time", "approval_id": approval.id},
                )
                return fail_approval(
                    "APPROVAL_PAYLOAD_MISMATCH",
                    "The approved action payload failed its integrity check and was not executed.",
                )

            # Reviewer revalidation.
            reviewer = db.get(User, approval.reviewed_by) if approval.reviewed_by else None
            if (
                reviewer is None
                or not reviewer.is_active
                or reviewer.id == approval.requested_by
                or not has_permission(reviewer.role, Permission.APPROVALS_REVIEW)
            ):
                return fail_approval(
                    "REVIEWER_NOT_AUTHORIZED",
                    "The approval reviewer is no longer authorized.",
                )
            if approval.reviewed_at is None:
                return fail_approval(
                    "APPROVAL_NOT_REVIEWED",
                    "The approval decision was not recorded.",
                )

            # Requester revalidation.
            tool_name = stored_payload.get("tool_name")
            raw_args = stored_payload.get("arguments")
            if not isinstance(tool_name, str) or not isinstance(raw_args, dict):
                return fail_approval(
                    "APPROVAL_PAYLOAD_MISMATCH",
                    "The approved action payload is malformed and was not executed.",
                )
            if requester is None or not requester.is_active:
                return fail_approval(
                    "USER_INACTIVE",
                    "The requesting account is no longer active.",
                )
            if execution.execution_status != ExecutionStatus.PENDING_APPROVAL:
                return fail_approval(
                    "EXECUTION_NOT_APPROVABLE",
                    "The execution is no longer waiting for approval.",
                    status=ApprovalStatus.FAILED,
                    tool_status=ToolExecutionStatus.DENIED,
                )

            registry_row = self._get_registry(db, tool_name)
            tool = get_tool(tool_name)
            decision = evaluate_tool_call(
                tool_name=tool_name,
                raw_arguments=raw_args,
                user_role=requester.role,
                registry_row=registry_row,
            )
            if (
                tool is None
                or decision.outcome != PolicyOutcome.REQUIRE_APPROVAL
                or decision.validated_arguments is None
            ):
                if decision.code in {"PERMISSION_DENIED"}:
                    write_audit(
                        db,
                        AuditEvent.PERMISSION_DENIED,
                        user_id=requester.id,
                        execution_id=execution.id,
                        outcome=AuditOutcome.DENIED,
                        resource_type="tool",
                        resource_id=tool_name,
                        details={"code": decision.code, "stage": "approval_execution"},
                    )
                return fail_approval(
                    decision.code,
                    decision.message,
                    tool_status=ToolExecutionStatus.DENIED,
                )
            # The payload must still be the exact canonical action that was approved.
            canonical_args = decision.validated_arguments
            canonical_payload = {"tool_name": tool_name, "arguments": canonical_args}
            if recompute_payload_hash(canonical_payload) != approval.payload_hash:
                write_audit(
                    db,
                    AuditEvent.APPROVAL_PAYLOAD_MISMATCH,
                    user_id=requester.id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"stage": "execution_time_canonical", "approval_id": approval.id},
                )
                return fail_approval(
                    "APPROVAL_PAYLOAD_MISMATCH",
                    "The approved action payload failed its integrity check and was not executed.",
                )

            try:
                validated = tool.validate_arguments(canonical_args)
            except ToolArgumentError:
                return fail_approval(
                    "INVALID_TOOL_ARGUMENTS",
                    "The approved tool arguments are no longer valid.",
                    tool_status=ToolExecutionStatus.DENIED,
                )

            row_exec = ToolExecution(
                execution_id=execution.id,
                approval_id=approval.id,
                tool_name=tool_name,
                arguments=canonical_args,
                status=ToolExecutionStatus.EXECUTING,
                risk_level=approval.risk_level,
                requires_approval=True,
                idempotency_key=idempotency_key,
            )
            db.add(row_exec)
            db.flush()
            write_audit(
                db,
                AuditEvent.TOOL_INVOKED,
                user_id=requester.id,
                execution_id=execution.id,
                outcome=AuditOutcome.INFO,
                resource_type="tool",
                resource_id=tool_name,
                details={
                    "tool_execution_id": row_exec.id,
                    "approval_id": approval.id,
                    "risk_level": approval.risk_level.value,
                },
            )
            ctx = ToolContext(
                db=db,
                settings=self._settings,
                user_id=requester.id,
                role=requester.role.value,
                execution_id=execution.id,
                approval_id=approval.id,
            )
            try:
                result = self._run_tool_in_savepoint(db, tool, ctx, validated)
            except ToolExecutionError as exc:
                approval.status = ApprovalStatus.FAILED
                outcome = self._mark_failed(
                    db,
                    row_exec,
                    exc.code,
                    exc.message,
                    user_id=requester.id,
                    execution_id=execution.id,
                    approval_id=approval.id,
                )
                write_audit(
                    db,
                    AuditEvent.APPROVAL_EXECUTION_FAILED,
                    user_id=requester.id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"approval_id": approval.id, "code": exc.code},
                )
                return outcome
            except Exception:
                logger.exception("Unexpected approved tool failure for approval %s", approval.id)
                approval.status = ApprovalStatus.FAILED
                outcome = self._mark_failed(
                    db,
                    row_exec,
                    "TOOL_EXECUTION_ERROR",
                    "The operation could not be completed.",
                    user_id=requester.id,
                    execution_id=execution.id,
                    approval_id=approval.id,
                )
                write_audit(
                    db,
                    AuditEvent.APPROVAL_EXECUTION_FAILED,
                    user_id=requester.id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.FAILURE,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"approval_id": approval.id, "code": "TOOL_EXECUTION_ERROR"},
                )
                return outcome

            row_exec.status = ToolExecutionStatus.EXECUTED
            row_exec.result = result
            row_exec.completed_at = utcnow()
            approval.status = ApprovalStatus.EXECUTED
            approval.executed_at = utcnow()
            db.flush()
            write_audit(
                db,
                AuditEvent.TOOL_EXECUTED,
                user_id=requester.id,
                execution_id=execution.id,
                outcome=AuditOutcome.SUCCESS,
                resource_type="tool",
                resource_id=tool_name,
                details={
                    "tool_execution_id": row_exec.id,
                    "approval_id": approval.id,
                    "risk_level": approval.risk_level.value,
                },
            )
            write_audit(
                db,
                AuditEvent.SENSITIVE_OPERATION_EXECUTED,
                user_id=requester.id,
                execution_id=execution.id,
                outcome=AuditOutcome.SUCCESS,
                resource_type="tool",
                resource_id=tool_name,
                details={
                    "approval_id": approval.id,
                    "tool_execution_id": row_exec.id,
                    "risk_level": approval.risk_level.value,
                },
            )
            return ToolExecutionOutcome(
                ok=True,
                status=ToolExecutionStatus.EXECUTED,
                tool_execution_id=row_exec.id,
                result=result,
            )
