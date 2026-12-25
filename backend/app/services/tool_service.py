"""Tool registry read and admin enable/disable services."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.exceptions import ForbiddenError, NotFoundError
from app.core.permissions import Permission, has_permission
from app.models.enums import AuditOutcome
from app.models.tool import ToolRegistry
from app.models.user import User
from app.schemas.tool import ToolOut, ToolUpdateRequest
from app.services.serializers import tool_to_out


def list_tools(db: Session) -> list[ToolOut]:
    rows = db.execute(select(ToolRegistry).order_by(ToolRegistry.id.asc())).scalars().all()
    return [tool_to_out(row) for row in rows]


def get_tool_by_id(db: Session, tool_id: int) -> ToolOut:
    row = db.get(ToolRegistry, tool_id)
    if row is None:
        raise NotFoundError("The tool was not found.")
    return tool_to_out(row)


def update_tool(db: Session, actor: User, tool_id: int, payload: ToolUpdateRequest) -> ToolOut:
    """Enable or disable a registered tool. Metadata and permissions are never editable."""
    if not actor.is_active or not has_permission(actor.role, Permission.TOOLS_MANAGE):
        raise ForbiddenError("Administrator access is required to manage tools.")
    row = db.get(ToolRegistry, tool_id)
    if row is None:
        raise NotFoundError("The tool was not found.")
    if row.is_enabled != payload.is_enabled:
        previous = row.is_enabled
        row.is_enabled = payload.is_enabled
        event = AuditEvent.TOOL_ENABLED if payload.is_enabled else AuditEvent.TOOL_DISABLED
        write_audit(
            db,
            event,
            user_id=actor.id,
            outcome=AuditOutcome.SUCCESS,
            resource_type="tool",
            resource_id=row.tool_name,
            details={
                "tool_id": row.id,
                "tool_name": row.tool_name,
                "before": previous,
                "after": payload.is_enabled,
            },
        )
        db.commit()
        db.refresh(row)
    return tool_to_out(row)
