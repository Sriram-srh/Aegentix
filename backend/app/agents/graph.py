"""LangGraph workflow for AEGENTIX agent executions.

The graph separates untrusted LLM reasoning from deterministic authorization:
agent -> policy -> execute_tool (regular) or
agent -> policy -> request_approval -> await_approval -> review_decision -> execute_tool.
Approval pauses use LangGraph's durable interrupt/resume with a persistent checkpointer.
"""

from __future__ import annotations

import json
import logging
import threading
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, Literal

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.prompts import build_agent_messages
from app.agents.provider import LLMProviderError
from app.agents.schemas import AgentDecision
from app.agents.state import AgentState
from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.database import session_scope
from app.core.permissions import Permission, has_permission
from app.core.time import utcnow
from app.guardrails.output_validator import validate_final_response
from app.guardrails.permission_checker import role_can_use_tool
from app.guardrails.policy_engine import (
    PolicyDecision,
    PolicyOutcome,
    build_action_payload,
    evaluate_tool_call,
    payload_hash,
    recompute_payload_hash,
    target_resource_for,
)
from app.models.approval import ApprovalRequest
from app.models.enums import (
    ApprovalStatus,
    AuditOutcome,
    ExecutionStatus,
    RiskLevel,
)
from app.models.execution import AgentExecution
from app.models.tool import ToolRegistry
from app.models.user import User
from app.tools.base import ToolArgumentError, ToolContext, ToolExecutionError
from app.tools.registry import all_tool_names, get_tool

if TYPE_CHECKING:  # pragma: no cover
    from app.core.runtime import Runtime

logger = logging.getLogger("aegentix.agent.graph")

RECOVERABLE_TOOL_ERRORS = frozenset({"RECORD_NOT_FOUND", "VALIDATION_ERROR"})
MAX_RECOVERY_ATTEMPTS = 1

FINAL_STATUS_TO_EXECUTION: dict[str, ExecutionStatus] = {
    "COMPLETED": ExecutionStatus.COMPLETED,
    "BLOCKED": ExecutionStatus.BLOCKED,
    "FAILED": ExecutionStatus.FAILED,
    "REJECTED": ExecutionStatus.REJECTED,
    "EXPIRED": ExecutionStatus.EXPIRED,
    "PENDING_APPROVAL": ExecutionStatus.PENDING_APPROVAL,
}


def _safe_iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.isoformat()


def _describe_tool_arguments(tool: Any) -> dict[str, str]:
    """Compact, model-readable argument summary with bounds and defaults.

    Small local models otherwise guess values such as ``limit: 100`` or invent
    authorization fields. The policy engine still validates every proposal.
    """
    described: dict[str, str] = {}
    for field_name, field in tool.args_model.model_fields.items():
        annotation = str(field.annotation)
        if "str" in annotation:
            kind = "string"
        elif "bool" in annotation:
            kind = "boolean"
        elif "int" in annotation:
            kind = "integer"
        elif "float" in annotation:
            kind = "number"
        else:
            kind = "value"
        parts = [kind, "required" if field.is_required() else "optional"]

        min_length = max_length = None
        ge = le = gt = lt = None
        for meta in field.metadata:
            if getattr(meta, "min_length", None) is not None:
                min_length = meta.min_length
            if getattr(meta, "max_length", None) is not None:
                max_length = meta.max_length
            if getattr(meta, "ge", None) is not None:
                ge = meta.ge
            if getattr(meta, "le", None) is not None:
                le = meta.le
            if getattr(meta, "gt", None) is not None:
                gt = meta.gt
            if getattr(meta, "lt", None) is not None:
                lt = meta.lt
        if min_length is not None and max_length is not None:
            parts.append(f"length {min_length}-{max_length}")
        else:
            if min_length is not None:
                parts.append(f"min length {min_length}")
            if max_length is not None:
                parts.append(f"max length {max_length}")

        if ge is not None and le is not None:
            parts.append(f"{ge}-{le}")
        elif gt is not None and lt is not None:
            parts.append(f">{gt} and <{lt}")
        elif gt is not None:
            parts.append(f"> {gt}")
        elif ge is not None:
            parts.append(f">= {ge}")
        if lt is not None and not (gt is not None and lt is not None):
            parts.append(f"< {lt}")
        elif le is not None and not (ge is not None and le is not None):
            parts.append(f"<= {le}")

        if not field.is_required():
            default = field.default
            if default is not None and isinstance(default, (str, int, float, bool)):
                parts.append(f"default {json.dumps(default)}")
        described[field_name] = ", ".join(parts)
    return described


def _argument_names(value: Any) -> list[str]:
    """Return only submitted argument keys so model feedback never echoes values."""
    if not isinstance(value, dict):
        return []
    return sorted(str(key)[:64] for key in list(value)[:20])


class AgentGraphRunner:
    """Compiled graph wrapper with a serialization lock around checkpointer access."""

    def __init__(self, runtime: Runtime) -> None:
        self._runtime = runtime
        self._lock = threading.RLock()
        graph = build_agent_graph(runtime)
        self._graph = graph.compile(checkpointer=runtime.checkpointer)
        self._recursion_limit = max(25, runtime.settings.agent_max_iterations * 5 + 15)

    def _config(self, execution_id: int) -> dict[str, Any]:
        return {
            "configurable": {"thread_id": f"execution:{execution_id}"},
            "recursion_limit": self._recursion_limit,
        }

    def start(self, execution_id: int, initial_state: AgentState) -> dict[str, Any]:
        with self._lock:
            return self._graph.invoke(initial_state, config=self._config(execution_id))

    def resume(self, execution_id: int, resume_payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            return self._graph.invoke(Command(resume=resume_payload), config=self._config(execution_id))

    def get_state(self, execution_id: int) -> dict[str, Any] | None:
        with self._lock:
            snapshot = self._graph.get_state(self._config(execution_id))
            return dict(snapshot.values) if snapshot and snapshot.values else None


def build_agent_graph(runtime: Runtime) -> StateGraph:
    """Build the uncompiled workflow using the runtime's provider, DB and tools."""
    settings = runtime.settings
    session_factory = runtime.session_factory
    provider = runtime.llm_provider
    tool_executor = runtime.tool_executor

    def _approval_precondition_error(
        db: Session,
        *,
        user: User,
        execution_id: int,
        tool_name: str,
        validated_arguments: dict[str, Any],
    ) -> ToolExecutionError | None:
        """Run a tool's deterministic pre-approval precondition checks."""
        tool = get_tool(tool_name)
        if tool is None:
            return None
        try:
            parsed = tool.validate_arguments(validated_arguments)
        except ToolArgumentError:
            return ToolExecutionError("INVALID_TOOL_ARGUMENTS", "The proposed tool arguments were invalid.")
        try:
            tool.preflight(
                ToolContext(
                    db=db,
                    settings=settings,
                    user_id=user.id,
                    role=user.role.value,
                    execution_id=execution_id,
                ),
                parsed,
            )
        except ToolExecutionError as exc:
            return exc
        return None

    # ------------------------------------------------------------------ nodes
    def agent_node(state: AgentState) -> dict[str, Any]:
        iteration = int(state.get("iteration", 0))
        execution_id = int(state["execution_id"])
        user_id = int(state["user_id"])
        if iteration >= settings.agent_max_iterations:
            return {
                "final_status": "FAILED",
                "error_code": "ITERATION_LIMIT",
                "response": "I couldn't finish within the allowed number of steps, so I stopped.",
            }

        with session_scope(session_factory) as db:
            user = db.get(User, user_id)
            if user is None or not user.is_active:
                return {
                    "final_status": "BLOCKED",
                    "error_code": "USER_INACTIVE",
                    "response": "This account is not active, so the request cannot be processed.",
                }
            role = user.role.value
            rows = {row.tool_name: row for row in db.execute(select(ToolRegistry)).scalars().all()}
            tool_catalog: list[dict[str, Any]] = []
            for name in all_tool_names():
                tool = get_tool(name)
                row = rows.get(name)
                if tool is None:
                    continue
                spec = tool.spec()
                enabled = bool(row.is_enabled) if row is not None else False
                tool_catalog.append(
                    {
                        "name": name,
                        "description": spec.description,
                        "risk_level": spec.risk_level.value,
                        "requires_approval": spec.requires_approval,
                        "enabled": enabled,
                        "allowed_for_role": role_can_use_tool(role, spec.permission.value),
                        "arguments": _describe_tool_arguments(tool),
                    }
                )

        messages = build_agent_messages(
            user_request=state.get("user_request", ""),
            role=role,
            iteration=iteration + 1,
            max_iterations=settings.agent_max_iterations,
            tools=tool_catalog,
            history=list(state.get("history", [])),
            steps=list(state.get("steps", [])),
        )
        try:
            decision: AgentDecision = provider.decide(messages)
        except LLMProviderError as exc:
            if exc.code == "LLM_INVALID_OUTPUT":
                response = (
                    "The AI model returned a response I couldn't use, so I stopped without "
                    "taking any action. Please rephrase your request and try again."
                )
            else:
                response = "I couldn't reach the AI model right now. Please try again shortly."
            return {
                "iteration": iteration + 1,
                "final_status": "FAILED",
                "error_code": exc.code,
                "response": response,
            }
        except Exception:
            logger.exception("Unexpected LLM provider failure for execution %s", execution_id)
            return {
                "iteration": iteration + 1,
                "final_status": "FAILED",
                "error_code": "LLM_UNAVAILABLE",
                "response": "I couldn't reach the AI model right now. Please try again shortly.",
            }

        next_iteration = iteration + 1
        if decision.type == "final":
            checked = validate_final_response(decision.response)
            if not checked.allowed:
                return {
                    "iteration": next_iteration,
                    "final_status": "FAILED",
                    "error_code": checked.code or "INVALID_AGENT_OUTPUT",
                    "response": checked.message or "The agent returned an unusable response.",
                }
            return {
                "iteration": next_iteration,
                "proposed_tool": None,
                "response": checked.text,
                "final_status": "COMPLETED",
                "error_code": None,
            }

        return {
            "iteration": next_iteration,
            "proposed_tool": {
                "tool_name": decision.tool_name,
                "arguments": decision.arguments,
                "reason": decision.reason,
            },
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
            "final_status": None,
            "error_code": None,
        }

    def policy_node(state: AgentState) -> dict[str, Any]:
        execution_id = int(state["execution_id"])
        user_id = int(state["user_id"])
        proposed = state.get("proposed_tool") or {}
        tool_name = proposed.get("tool_name")
        raw_arguments = proposed.get("arguments")
        reason = proposed.get("reason")

        with session_scope(session_factory) as db:
            user = db.get(User, user_id)
            registry_row: ToolRegistry | None = None
            if isinstance(tool_name, str):
                registry_row = (
                    db.execute(select(ToolRegistry).where(ToolRegistry.tool_name == tool_name))
                    .scalars()
                    .one_or_none()
                )
            if user is None or not user.is_active:
                write_audit(
                    db,
                    AuditEvent.AGENT_EXECUTION_BLOCKED,
                    user_id=user_id,
                    execution_id=execution_id,
                    outcome=AuditOutcome.DENIED,
                    details={"code": "USER_INACTIVE", "stage": "policy"},
                )
                return {
                    "policy_outcome": PolicyOutcome.BLOCK.value,
                    "policy_code": "USER_INACTIVE",
                    "policy_message": "This account is not active.",
                    "final_status": "BLOCKED",
                    "error_code": "USER_INACTIVE",
                    "response": "This account is not active, so the action cannot be performed.",
                }

            decision = evaluate_tool_call(
                tool_name=tool_name,
                raw_arguments=raw_arguments,
                user_role=user.role,
                registry_row=registry_row,
            )
            if (
                decision.outcome == PolicyOutcome.REQUIRE_APPROVAL
                and isinstance(tool_name, str)
                and decision.validated_arguments is not None
            ):
                precondition_error = _approval_precondition_error(
                    db,
                    user=user,
                    execution_id=execution_id,
                    tool_name=tool_name,
                    validated_arguments=decision.validated_arguments,
                )
                if precondition_error is not None:
                    decision = PolicyDecision(
                        outcome=PolicyOutcome.BLOCK,
                        code=precondition_error.code,
                        message=precondition_error.message,
                        tool_name=decision.tool_name,
                        risk_level=decision.risk_level,
                        required_permission=decision.required_permission,
                        validated_arguments=None,
                        approval_required=False,
                        audit_reason="approval_precondition_failed",
                    )
            audit_details: dict[str, Any] = {
                "tool_name": str(tool_name)[:64] if tool_name is not None else None,
                "outcome": decision.outcome.value,
                "code": decision.code,
                "risk_level": decision.risk_level.value,
                "approval_required": decision.approval_required,
                "reason": decision.audit_reason,
            }
            if decision.validation_errors:
                audit_details["validation_errors"] = decision.validation_errors[:5]
            write_audit(
                db,
                AuditEvent.POLICY_DECISION,
                user_id=user.id,
                execution_id=execution_id,
                outcome=(
                    AuditOutcome.DENIED if decision.outcome == PolicyOutcome.BLOCK else AuditOutcome.INFO
                ),
                resource_type="tool",
                resource_id=str(tool_name) if tool_name is not None else None,
                details=audit_details,
            )
            if decision.code == "PERMISSION_DENIED":
                write_audit(
                    db,
                    AuditEvent.PERMISSION_DENIED,
                    user_id=user.id,
                    execution_id=execution_id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="tool",
                    resource_id=str(tool_name),
                    details={
                        "required_permission": decision.required_permission,
                        "role": user.role.value,
                        "stage": "policy",
                    },
                )

        if decision.outcome == PolicyOutcome.BLOCK:
            steps = list(state.get("steps", []))
            recovery_attempts = int(state.get("recovery_attempts", 0))
            if decision.code == "INVALID_TOOL_ARGUMENTS":
                # Invalid schema arguments are rejected before any action runs. Give the
                # model one bounded chance to correct them from non-sensitive error details.
                can_retry = recovery_attempts < MAX_RECOVERY_ATTEMPTS
                steps.append(
                    {
                        "type": "tool_result",
                        "tool_name": str(tool_name)[:64] if tool_name is not None else "unknown",
                        "success": False,
                        "executed": False,
                        "error_code": decision.code,
                        "error_message": decision.message,
                        "validation_errors": decision.validation_errors[:5],
                        "argument_names": _argument_names(raw_arguments),
                    }
                )
                return {
                    "policy_outcome": decision.outcome.value,
                    "policy_code": decision.code,
                    "policy_message": decision.message,
                    "risk_level": decision.risk_level.value,
                    "required_permission": decision.required_permission,
                    "steps": steps,
                    "proposed_tool": None,
                    "validated_arguments": None,
                    "approval_required": False,
                    "recovery_attempts": recovery_attempts + 1,
                    "final_status": None if can_retry else "BLOCKED",
                    "error_code": None if can_retry else decision.code,
                    "response": None if can_retry else decision.message,
                }
            return {
                "policy_outcome": decision.outcome.value,
                "policy_code": decision.code,
                "policy_message": decision.message,
                "risk_level": decision.risk_level.value,
                "required_permission": decision.required_permission,
                "final_status": "BLOCKED",
                "error_code": decision.code,
                "response": decision.message,
            }

        validated_args = decision.validated_arguments or {}
        if decision.outcome == PolicyOutcome.REQUIRE_APPROVAL:
            tool_label = str(tool_name)
            target = target_resource_for(tool_label, validated_args)
            default_reason = f"Agent proposed {tool_label} on {target}."
            state_reason = reason if isinstance(reason, str) and reason.strip() else default_reason
            return {
                "policy_outcome": decision.outcome.value,
                "policy_code": decision.code,
                "policy_message": decision.message,
                "validated_arguments": validated_args,
                "risk_level": decision.risk_level.value,
                "required_permission": decision.required_permission,
                "approval_required": True,
                "approval_id": None,
                "target_resource": target,
                "approval_reason": state_reason[:500],
            }

        return {
            "policy_outcome": decision.outcome.value,
            "policy_code": decision.code,
            "policy_message": decision.message,
            "validated_arguments": validated_args,
            "risk_level": decision.risk_level.value,
            "required_permission": decision.required_permission,
            "approval_required": False,
            "approval_id": None,
            "target_resource": None,
        }

    def request_approval_node(state: AgentState) -> dict[str, Any]:
        execution_id = int(state["execution_id"])
        user_id = int(state["user_id"])
        proposed = state.get("proposed_tool") or {}
        tool_name = proposed.get("tool_name")
        validated_args = state.get("validated_arguments")
        target_resource = state.get("target_resource")
        reason = state.get("approval_reason")
        risk_value = state.get("risk_level") or RiskLevel.HIGH.value

        if not isinstance(tool_name, str) or not isinstance(validated_args, dict):
            return {
                "final_status": "FAILED",
                "error_code": "APPROVAL_REQUEST_INVALID",
                "response": "The approval request could not be created.",
            }
        try:
            risk = RiskLevel(risk_value)
        except ValueError:
            risk = RiskLevel.HIGH

        action_payload = build_action_payload(tool_name, validated_args)
        digest = payload_hash(action_payload)

        try:
            with session_scope(session_factory) as db:
                execution = db.get(AgentExecution, execution_id)
                user = db.get(User, user_id)
                if (
                    execution is None
                    or user is None
                    or not user.is_active
                    or execution.user_id != user_id
                    or execution.execution_status != ExecutionStatus.RUNNING
                ):
                    return {
                        "final_status": "FAILED",
                        "error_code": "APPROVAL_REQUEST_INVALID",
                        "response": "The approval request could not be created.",
                    }
                precondition_error = _approval_precondition_error(
                    db,
                    user=user,
                    execution_id=execution.id,
                    tool_name=tool_name,
                    validated_arguments=validated_args,
                )
                if precondition_error is not None:
                    write_audit(
                        db,
                        AuditEvent.POLICY_DECISION,
                        user_id=user.id,
                        execution_id=execution.id,
                        outcome=AuditOutcome.DENIED,
                        resource_type="tool",
                        resource_id=tool_name,
                        details={
                            "decision": "DENY",
                            "outcome": PolicyOutcome.BLOCK.value,
                            "code": precondition_error.code,
                            "reason": "approval_precondition_failed",
                        },
                    )
                    return {
                        "final_status": "BLOCKED",
                        "error_code": precondition_error.code,
                        "response": precondition_error.message,
                        "policy_outcome": PolicyOutcome.BLOCK.value,
                        "policy_code": precondition_error.code,
                        "policy_message": precondition_error.message,
                        "approval_required": False,
                    }
                now = utcnow()
                expires_at = now + timedelta(minutes=settings.approval_ttl_minutes)
                approval = ApprovalRequest(
                    execution_id=execution.id,
                    requested_by=user_id,
                    action_type=tool_name,
                    action_payload=action_payload,
                    payload_hash=digest,
                    risk_level=risk,
                    reason=reason,
                    target_resource=target_resource,
                    status=ApprovalStatus.PENDING,
                    expires_at=expires_at,
                )
                db.add(approval)
                db.flush()
                execution.execution_status = ExecutionStatus.PENDING_APPROVAL
                pending_message = (
                    f"This action requires human approval. Approval request #{approval.id} is "
                    f"pending until {expires_at.isoformat()} UTC and has not been executed."
                )
                execution.response = pending_message
                execution.error_code = None
                write_audit(
                    db,
                    AuditEvent.APPROVAL_REQUESTED,
                    user_id=user_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.INFO,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={
                        "approval_id": approval.id,
                        "action_type": tool_name,
                        "target_resource": target_resource,
                        "risk_level": risk.value,
                        "payload_hash": digest,
                        "expires_at": expires_at.isoformat(),
                    },
                )
                approval_id = approval.id

            # Append the proposed call only after the approval is durably persisted.
            steps = list(state.get("steps", []))
            steps.append(
                {
                    "type": "tool_call",
                    "tool_name": tool_name,
                    "arguments": validated_args,
                    "reason": reason,
                    "status": "awaiting_approval",
                }
            )
            return {
                "approval_id": approval_id,
                "steps": steps,
                "response": pending_message,
                "final_status": "PENDING_APPROVAL",
                "error_code": None,
                "policy_code": "APPROVAL_REQUIRED",
            }
        except Exception:
            logger.exception("Failed to persist approval for execution %s", execution_id)
            return {
                "final_status": "FAILED",
                "error_code": "APPROVAL_PERSISTENCE_FAILED",
                "response": "The approval request could not be created, so the action was not performed.",
            }

    def await_approval_node(state: AgentState) -> dict[str, Any]:
        resume_value = interrupt(
            {
                "type": "approval_required",
                "approval_id": state.get("approval_id"),
                "execution_id": state.get("execution_id"),
            }
        )
        if not isinstance(resume_value, dict):
            resume_value = {}
        return {"resume_payload": resume_value}

    def review_decision_node(state: AgentState) -> dict[str, Any]:
        execution_id = int(state["execution_id"])
        user_id = int(state["user_id"])
        approval_id = state.get("approval_id")
        payload = state.get("resume_payload") or {}
        decision_value = payload.get("decision")
        reviewer_id = payload.get("reviewer_id")

        def _fail(code: str, message: str, status: str = "FAILED") -> dict[str, Any]:
            return {
                "approval_authorized": False,
                "final_status": status,
                "error_code": code,
                "response": message,
            }

        if not isinstance(approval_id, int):
            return _fail("APPROVAL_NOT_FOUND", "The approval request could not be found.")
        if not isinstance(reviewer_id, int):
            return _fail("APPROVAL_DECISION_INVALID", "The approval decision was invalid.")

        with session_scope(session_factory) as db:
            approval = (
                db.execute(select(ApprovalRequest).where(ApprovalRequest.id == approval_id).with_for_update())
                .scalars()
                .one_or_none()
            )
            execution = db.get(AgentExecution, execution_id)
            if (
                approval is None
                or execution is None
                or approval.execution_id != execution.id
                or execution.user_id != user_id
                or approval.requested_by != user_id
            ):
                return _fail("APPROVAL_NOT_FOUND", "The approval request could not be found.")
            now = utcnow()

            if decision_value == "rejected":
                if approval.status == ApprovalStatus.REJECTED:
                    return _fail(
                        "APPROVAL_REJECTED",
                        "The action was rejected by a reviewer and was not executed.",
                        "REJECTED",
                    )
                if approval.status == ApprovalStatus.EXPIRED or approval.expires_at <= now:
                    if approval.status == ApprovalStatus.PENDING:
                        approval.status = ApprovalStatus.EXPIRED
                        write_audit(
                            db,
                            AuditEvent.APPROVAL_EXPIRED,
                            user_id=approval.requested_by,
                            execution_id=execution.id,
                            outcome=AuditOutcome.FAILURE,
                            resource_type="approval",
                            resource_id=str(approval.id),
                            details={"approval_id": approval.id},
                        )
                    return _fail(
                        "APPROVAL_EXPIRED",
                        "The approval request has expired and cannot be executed.",
                        "EXPIRED",
                    )
                write_audit(
                    db,
                    AuditEvent.APPROVAL_DECISION_INVALID,
                    user_id=reviewer_id,
                    execution_id=execution.id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"reason": "state_mismatch", "status": approval.status.value},
                )
                return _fail(
                    "APPROVAL_DECISION_INVALID", "The approval decision did not match the stored state."
                )

            if decision_value != "approved":
                return _fail("APPROVAL_DECISION_INVALID", "The approval decision was invalid.")

            # Map already-terminal states without ever authorizing execution.
            if approval.status == ApprovalStatus.EXPIRED:
                return _fail(
                    "APPROVAL_EXPIRED",
                    "The approval request has expired and cannot be executed.",
                    "EXPIRED",
                )
            if approval.status == ApprovalStatus.REJECTED:
                return _fail(
                    "APPROVAL_REJECTED",
                    "The action was rejected by a reviewer and was not executed.",
                    "REJECTED",
                )
            if (
                approval.status != ApprovalStatus.APPROVED
                or approval.reviewed_by != reviewer_id
                or approval.reviewed_at is None
            ):
                if approval.status == ApprovalStatus.APPROVED:
                    approval.status = ApprovalStatus.FAILED
                    write_audit(
                        db,
                        AuditEvent.APPROVAL_EXECUTION_FAILED,
                        user_id=approval.requested_by,
                        execution_id=execution.id,
                        outcome=AuditOutcome.FAILURE,
                        resource_type="approval",
                        resource_id=str(approval.id),
                        details={"approval_id": approval.id, "reason": "reviewer_mismatch"},
                    )
                return _fail(
                    "APPROVAL_STATE_INVALID",
                    "The approval is no longer in a state that can be executed.",
                )

            if approval.expires_at <= now:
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
                    details={"approval_id": approval.id, "checked_at": "execution_time"},
                )
                return _fail(
                    "APPROVAL_EXPIRED",
                    "The approval request has expired and cannot be executed.",
                    "EXPIRED",
                )

            stored_payload = approval.action_payload if isinstance(approval.action_payload, dict) else None
            if stored_payload is None or recompute_payload_hash(stored_payload) != approval.payload_hash:
                approval.status = ApprovalStatus.FAILED
                db.flush()
                write_audit(
                    db,
                    AuditEvent.APPROVAL_PAYLOAD_MISMATCH,
                    user_id=approval.requested_by,
                    execution_id=execution.id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"approval_id": approval.id, "stage": "review_decision"},
                )
                return _fail(
                    "APPROVAL_PAYLOAD_MISMATCH",
                    "The approved action failed its integrity check and was not executed.",
                )

            reviewer = db.get(User, reviewer_id)
            if (
                reviewer is None
                or not reviewer.is_active
                or reviewer.id == approval.requested_by
                or not has_permission(reviewer.role, Permission.APPROVALS_REVIEW)
            ):
                approval.status = ApprovalStatus.FAILED
                db.flush()
                write_audit(
                    db,
                    AuditEvent.APPROVAL_EXECUTION_FAILED,
                    user_id=approval.requested_by,
                    execution_id=execution.id,
                    outcome=AuditOutcome.DENIED,
                    resource_type="approval",
                    resource_id=str(approval.id),
                    details={"approval_id": approval.id, "reason": "reviewer_not_authorized"},
                )
                return _fail(
                    "REVIEWER_NOT_AUTHORIZED",
                    "The approval reviewer is not authorized, so the action was not executed.",
                )

            if execution.execution_status != ExecutionStatus.PENDING_APPROVAL:
                approval.status = ApprovalStatus.FAILED
                db.flush()
                return _fail(
                    "EXECUTION_NOT_APPROVABLE",
                    "The execution is no longer waiting for approval.",
                )

            approved_tool = stored_payload.get("tool_name")
            return {
                "approval_authorized": True,
                "proposed_tool": {
                    "tool_name": approved_tool,
                    "arguments": stored_payload.get("arguments"),
                    "reason": approval.reason,
                },
                "validated_arguments": stored_payload.get("arguments"),
                "risk_level": approval.risk_level.value,
                "policy_outcome": PolicyOutcome.REQUIRE_APPROVAL.value,
                "final_status": None,
                "error_code": None,
            }

    def execute_tool_node(state: AgentState) -> dict[str, Any]:
        execution_id = int(state["execution_id"])
        user_id = int(state["user_id"])
        approval_id = state.get("approval_id")
        proposed = state.get("proposed_tool") or {}
        tool_name = proposed.get("tool_name")

        # ----------------------------------------------- approval-bound execution
        if isinstance(approval_id, int) and state.get("approval_authorized"):
            outcome = tool_executor.execute_approved(
                session_factory,
                execution_id=execution_id,
                user_id=user_id,
                approval_id=approval_id,
            )
            steps = list(state.get("steps", []))
            if outcome.ok:
                result = outcome.result or {}
                steps.append(
                    {
                        "type": "tool_result",
                        "tool_name": tool_name,
                        "approval_id": approval_id,
                        "success": True,
                        "result": result,
                    }
                )
                return {
                    "steps": steps,
                    "last_tool_result": result,
                    "final_status": "COMPLETED",
                    "error_code": None,
                    "response": (
                        f"The approved action `{tool_name}` was executed successfully. "
                        "The record has been soft-deleted and is no longer visible in active records."
                        if tool_name == "delete_record"
                        else f"The approved action `{tool_name}` was executed successfully."
                    ),
                }
            steps.append(
                {
                    "type": "tool_result",
                    "tool_name": tool_name,
                    "approval_id": approval_id,
                    "success": False,
                    "error_code": outcome.error_code,
                }
            )
            final_status = "EXPIRED" if outcome.error_code == "APPROVAL_EXPIRED" else "FAILED"
            return {
                "steps": steps,
                "final_status": final_status,
                "error_code": outcome.error_code or "APPROVAL_EXECUTION_FAILED",
                "response": outcome.error_message or "The approved action could not be executed.",
            }

        # ------------------------------------------------------ regular execution
        if state.get("policy_outcome") != PolicyOutcome.ALLOW.value:
            return {
                "final_status": "FAILED",
                "error_code": "POLICY_STATE_INVALID",
                "response": "The action could not be authorized and was not executed.",
            }
        validated_args = state.get("validated_arguments")
        if not isinstance(tool_name, str) or not isinstance(validated_args, dict):
            return {
                "final_status": "FAILED",
                "error_code": "POLICY_STATE_INVALID",
                "response": "The action could not be authorized and was not executed.",
            }
        iteration = int(state.get("iteration", 0))
        idempotency_key = f"execution:{execution_id}:iteration:{iteration}"
        outcome = tool_executor.execute_without_approval(
            session_factory,
            execution_id=execution_id,
            user_id=user_id,
            tool_name=tool_name,
            arguments=validated_args,
            idempotency_key=idempotency_key,
        )
        steps = list(state.get("steps", []))
        steps.append(
            {
                "type": "tool_call",
                "tool_name": tool_name,
                "arguments": validated_args,
            }
        )
        if outcome.ok:
            result = outcome.result or {}
            steps.append(
                {
                    "type": "tool_result",
                    "tool_name": tool_name,
                    "success": True,
                    "result": result,
                }
            )
            return {
                "steps": steps,
                "last_tool_result": result,
                "final_status": None,
                "error_code": None,
                "policy_outcome": None,
                "proposed_tool": None,
                "validated_arguments": None,
            }
        steps.append(
            {
                "type": "tool_result",
                "tool_name": tool_name,
                "success": False,
                "error_code": outcome.error_code,
                "error_message": outcome.error_message,
            }
        )
        recovery_attempts = int(state.get("recovery_attempts", 0))
        if outcome.error_code in RECOVERABLE_TOOL_ERRORS and recovery_attempts < MAX_RECOVERY_ATTEMPTS:
            # The tool ran and failed without side effects (savepoint rollback). Let the
            # agent explain the failure or correct the request once, within the iteration cap.
            return {
                "steps": steps,
                "recovery_attempts": recovery_attempts + 1,
                "final_status": None,
                "error_code": None,
                "response": None,
                "policy_outcome": None,
                "proposed_tool": None,
                "validated_arguments": None,
                "approval_required": False,
                "approval_authorized": False,
            }
        blocked = outcome.error_code
        execution_blocked = blocked in {
            "PERMISSION_DENIED",
            "TOOL_DISABLED",
            "UNKNOWN_TOOL",
            "TOOL_NOT_REGISTERED",
            "TOOL_POLICY_MISMATCH",
            "INVALID_TOOL_ARGUMENTS",
            "USER_INACTIVE",
            "APPROVAL_REQUIRED",
            "ACTION_RISK_BLOCKED",
        }
        return {
            "steps": steps,
            "final_status": "BLOCKED" if execution_blocked else "FAILED",
            "error_code": outcome.error_code or "TOOL_EXECUTION_FAILED",
            "response": outcome.error_message or "The operation could not be completed.",
        }

    # ---------------------------------------------------------------- routing
    def route_after_agent(state: AgentState) -> Literal["policy", "__end__"]:
        if state.get("final_status"):
            return "__end__"
        return "policy" if state.get("proposed_tool") else "__end__"

    def route_after_policy(
        state: AgentState,
    ) -> Literal["agent", "execute_tool", "request_approval", "__end__"]:
        if state.get("final_status"):
            return "__end__"
        outcome = state.get("policy_outcome")
        if outcome == PolicyOutcome.ALLOW.value:
            return "execute_tool"
        if outcome == PolicyOutcome.REQUIRE_APPROVAL.value:
            return "request_approval"
        if state.get("policy_code") == "INVALID_TOOL_ARGUMENTS":
            return "agent"
        return "__end__"

    def route_after_request(state: AgentState) -> Literal["await_approval", "__end__"]:
        if state.get("final_status") == "PENDING_APPROVAL" and isinstance(state.get("approval_id"), int):
            return "await_approval"
        return "__end__"

    def route_after_review(state: AgentState) -> Literal["execute_tool", "__end__"]:
        if state.get("approval_authorized") and not state.get("final_status"):
            return "execute_tool"
        return "__end__"

    def route_after_execute(state: AgentState) -> Literal["agent", "__end__"]:
        if state.get("final_status"):
            return "__end__"
        if isinstance(state.get("approval_id"), int):
            return "__end__"
        return "agent"

    # ------------------------------------------------------------------ graph
    workflow = StateGraph(AgentState)
    workflow.add_node("agent", agent_node)
    workflow.add_node("policy", policy_node)
    workflow.add_node("request_approval", request_approval_node)
    workflow.add_node("await_approval", await_approval_node)
    workflow.add_node("review_decision", review_decision_node)
    workflow.add_node("execute_tool", execute_tool_node)

    workflow.add_edge(START, "agent")
    workflow.add_conditional_edges(
        "agent",
        route_after_agent,
        {"policy": "policy", "__end__": END},
    )
    workflow.add_conditional_edges(
        "policy",
        route_after_policy,
        {
            "agent": "agent",
            "execute_tool": "execute_tool",
            "request_approval": "request_approval",
            "__end__": END,
        },
    )
    workflow.add_conditional_edges(
        "request_approval",
        route_after_request,
        {"await_approval": "await_approval", "__end__": END},
    )
    workflow.add_edge("await_approval", "review_decision")
    workflow.add_conditional_edges(
        "review_decision",
        route_after_review,
        {"execute_tool": "execute_tool", "__end__": END},
    )
    workflow.add_conditional_edges(
        "execute_tool",
        route_after_execute,
        {"agent": "agent", "__end__": END},
    )
    return workflow
