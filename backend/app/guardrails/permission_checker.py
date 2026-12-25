"""Backend permission checks independent of LLM output."""

from __future__ import annotations

from app.core.permissions import Permission, has_permission, is_reviewer
from app.models.enums import Role
from app.models.tool import ToolRegistry
from app.tools.base import ToolSpec


def role_can_use_tool(role: Role | str | None, required_permission: str) -> bool:
    """Return True only when the role explicitly holds the permission."""
    if not required_permission:
        return False
    return has_permission(role, required_permission)


def role_can_review_approvals(role: Role | str | None) -> bool:
    return is_reviewer(role) and has_permission(role, Permission.APPROVALS_REVIEW)


def registry_matches_spec(row: ToolRegistry, spec: ToolSpec) -> bool:
    """Fail closed if database policy metadata diverges from code-defined policy."""
    return (
        row.tool_name == spec.name
        and row.required_permission == spec.permission.value
        and row.risk_level == spec.risk_level
    )
