"""Deterministic policy engine.

The LLM proposes; this module authorizes. Its decisions depend only on the
code-defined tool spec, registry metadata, authenticated role and validated
arguments. No LLM output is trusted as authorization data.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from app.guardrails.permission_checker import (
    registry_matches_spec,
    role_can_use_tool,
)
from app.guardrails.risk import classify_tool_risk, risk_rank
from app.models.enums import RiskLevel, Role, ToolCategory
from app.models.tool import ToolRegistry
from app.tools.base import ToolArgumentError
from app.tools.registry import get_tool


class PolicyOutcome(StrEnum):
    ALLOW = "ALLOW"
    REQUIRE_APPROVAL = "REQUIRE_APPROVAL"
    BLOCK = "BLOCK"


@dataclass(frozen=True)
class PolicyDecision:
    outcome: PolicyOutcome
    code: str
    message: str
    tool_name: str
    risk_level: RiskLevel
    required_permission: str | None = None
    validated_arguments: dict[str, Any] | None = None
    approval_required: bool = False
    audit_reason: str = ""
    validation_errors: list[dict[str, Any]] = field(default_factory=list)


def canonical_json(payload: dict[str, Any]) -> str:
    """Deterministic canonical JSON used for immutable payload hashing."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def build_action_payload(tool_name: str, validated_arguments: dict[str, Any]) -> dict[str, Any]:
    """The exact, immutable action payload bound to an approval request."""
    return {"tool_name": tool_name, "arguments": validated_arguments}


def payload_hash(payload: dict[str, Any]) -> str:
    """SHA-256 hash of the canonical action payload."""
    return hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()


def _blocked(
    code: str,
    message: str,
    *,
    tool_name: str,
    risk: RiskLevel = RiskLevel.CRITICAL,
    required_permission: str | None = None,
    audit_reason: str = "",
    validation_errors: list[dict[str, Any]] | None = None,
) -> PolicyDecision:
    return PolicyDecision(
        outcome=PolicyOutcome.BLOCK,
        code=code,
        message=message,
        tool_name=tool_name,
        risk_level=risk,
        required_permission=required_permission,
        audit_reason=audit_reason or code,
        validation_errors=validation_errors or [],
    )


def evaluate_tool_call(
    *,
    tool_name: Any,
    raw_arguments: Any,
    user_role: Role | str,
    registry_row: ToolRegistry | None,
) -> PolicyDecision:
    """Evaluate a proposed tool invocation against backend policy."""
    if not isinstance(tool_name, str) or not tool_name:
        return _blocked(
            "INVALID_TOOL_CALL",
            "The agent proposed an invalid tool call.",
            tool_name=str(tool_name),
            audit_reason="missing_tool_name",
        )

    tool = get_tool(tool_name)
    if tool is None:
        return _blocked(
            "UNKNOWN_TOOL",
            "The requested tool is not registered.",
            tool_name=tool_name,
            audit_reason="unknown_tool",
        )

    spec = tool.spec()
    code_risk = classify_tool_risk(spec)
    if registry_row is None:
        return _blocked(
            "TOOL_NOT_REGISTERED",
            "The requested tool is not available in the tool registry.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="missing_registry_row",
        )
    if not registry_matches_spec(registry_row, spec):
        return _blocked(
            "TOOL_POLICY_MISMATCH",
            "The tool configuration does not match the platform policy and was blocked.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="registry_policy_mismatch",
        )
    if not registry_row.is_enabled:
        return _blocked(
            "TOOL_DISABLED",
            "That action is currently disabled by an administrator.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="tool_disabled",
        )
    if not role_can_use_tool(user_role, spec.permission.value):
        return _blocked(
            "PERMISSION_DENIED",
            "Your role does not permit that action.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="role_permission_denied",
        )
    if not isinstance(raw_arguments, dict):
        return _blocked(
            "INVALID_TOOL_ARGUMENTS",
            "The proposed tool arguments were invalid.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="arguments_not_object",
        )
    try:
        validated = tool.validate_arguments(raw_arguments)
    except ToolArgumentError as exc:
        return _blocked(
            "INVALID_TOOL_ARGUMENTS",
            "The proposed tool arguments were invalid.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="argument_schema_validation_failed",
            validation_errors=exc.errors,
        )

    validated_args = validated.model_dump(mode="json")
    if risk_rank(code_risk) >= risk_rank(RiskLevel.CRITICAL):
        return _blocked(
            "ACTION_RISK_BLOCKED",
            "Critical actions are blocked by default.",
            tool_name=tool_name,
            risk=code_risk,
            required_permission=spec.permission.value,
            audit_reason="critical_action_blocked",
        )

    # Any DELETE, any high-risk tool, or an explicitly approval-gated tool requires
    # human approval. The LLM cannot change this classification.
    approval_required = bool(
        spec.requires_approval
        or spec.category == ToolCategory.DELETE
        or risk_rank(code_risk) >= risk_rank(RiskLevel.HIGH)
    )
    if approval_required:
        return PolicyDecision(
            outcome=PolicyOutcome.REQUIRE_APPROVAL,
            code="APPROVAL_REQUIRED",
            message="This action requires human approval before it can be executed.",
            tool_name=tool_name,
            risk_level=code_risk,
            required_permission=spec.permission.value,
            validated_arguments=validated_args,
            approval_required=True,
            audit_reason="high_risk_action_requires_approval",
        )

    return PolicyDecision(
        outcome=PolicyOutcome.ALLOW,
        code="POLICY_ALLOWED",
        message="The action is permitted by policy.",
        tool_name=tool_name,
        risk_level=code_risk,
        required_permission=spec.permission.value,
        validated_arguments=validated_args,
        approval_required=False,
        audit_reason="low_or_medium_risk_permitted",
    )


def target_resource_for(tool_name: str, arguments: dict[str, Any]) -> str:
    """Build a stable, non-sensitive label for the approval dossier."""
    record_id = arguments.get("record_id")
    if record_id is not None:
        return f"record:{record_id}"
    if tool_name in {"search_records", "create_record"}:
        return "records:own"
    if tool_name in {"search_knowledge", "get_record_details"}:
        return "knowledge" if tool_name == "search_knowledge" else "records:own"
    return f"tool:{tool_name}"


def recompute_payload_hash(payload: dict[str, Any]) -> str:
    """Recompute the hash of a stored payload for integrity verification."""
    return payload_hash(payload)
