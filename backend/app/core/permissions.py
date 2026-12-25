"""Role-based permission definitions.

Permissions are deterministic and independent of LLM output.
Ownership isolation is enforced separately in queries and is never bypassed by role.
"""

from __future__ import annotations

from enum import StrEnum

from app.models.enums import Role


class Permission(StrEnum):
    RECORDS_READ = "records:read"
    RECORDS_CREATE = "records:create"
    RECORDS_UPDATE = "records:update"
    RECORDS_DELETE = "records:delete"
    KNOWLEDGE_READ = "knowledge:read"
    APPROVALS_REVIEW = "approvals:review"
    TOOLS_MANAGE = "tools:manage"
    USERS_MANAGE = "users:manage"
    AUDIT_READ = "audit:read"


ROLE_PERMISSIONS: dict[Role, frozenset[Permission]] = {
    Role.VIEWER: frozenset(
        {
            Permission.RECORDS_READ,
            Permission.KNOWLEDGE_READ,
        }
    ),
    Role.OPERATOR: frozenset(
        {
            Permission.RECORDS_READ,
            Permission.KNOWLEDGE_READ,
            Permission.RECORDS_CREATE,
            Permission.RECORDS_UPDATE,
            Permission.RECORDS_DELETE,
            Permission.APPROVALS_REVIEW,
        }
    ),
    Role.ADMIN: frozenset(
        {
            Permission.RECORDS_READ,
            Permission.KNOWLEDGE_READ,
            Permission.RECORDS_CREATE,
            Permission.RECORDS_UPDATE,
            Permission.RECORDS_DELETE,
            Permission.APPROVALS_REVIEW,
            Permission.TOOLS_MANAGE,
            Permission.USERS_MANAGE,
            Permission.AUDIT_READ,
        }
    ),
}

REVIEWER_ROLES: frozenset[Role] = frozenset({Role.ADMIN, Role.OPERATOR})


def coerce_role(role: Role | str | None) -> Role | None:
    if role is None:
        return None
    if isinstance(role, Role):
        return role
    try:
        return Role(str(role).upper())
    except ValueError:
        return None


def permissions_for_role(role: Role | str | None) -> frozenset[Permission]:
    coerced = coerce_role(role)
    if coerced is None:
        return frozenset()
    return ROLE_PERMISSIONS.get(coerced, frozenset())


def has_permission(role: Role | str | None, permission: Permission | str) -> bool:
    coerced = coerce_role(role)
    if coerced is None:
        return False
    try:
        perm = permission if isinstance(permission, Permission) else Permission(str(permission))
    except ValueError:
        return False
    return perm in ROLE_PERMISSIONS.get(coerced, frozenset())


def is_reviewer(role: Role | str | None) -> bool:
    coerced = coerce_role(role)
    return coerced in REVIEWER_ROLES if coerced is not None else False
