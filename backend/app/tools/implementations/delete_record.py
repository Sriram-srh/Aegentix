"""delete_record – soft-delete one of the user's records after human approval."""

from __future__ import annotations

from typing import Any

from pydantic import Field
from sqlalchemy.orm import Session

from app.core.permissions import Permission
from app.core.time import utcnow
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext, ToolExecutionError
from app.tools.implementations._common import record_summary


class DeleteRecordArgs(ToolArguments):
    record_id: int = Field(gt=0)


def resolve_delete_target(
    db: Session,
    user_id: int,
    record_id: int,
    *,
    lock: bool = False,
) -> Record:
    """Resolve an active record the authenticated user is allowed to delete.

    Ownership and deletion checks happen in the backend before any approval is
    created and again immediately before the soft delete is applied. The denied
    response never includes record content, owner, or other private metadata.
    """
    query = db.query(Record).filter(Record.id == record_id)
    if lock:
        query = query.with_for_update()
    record = query.one_or_none()
    if record is None:
        raise ToolExecutionError("RECORD_NOT_FOUND", "The record was not found.")
    if record.owner_id != user_id:
        raise ToolExecutionError("RECORD_ACCESS_DENIED", "You do not have access to this record.")
    if record.deleted_at is not None:
        # Soft-deleted records are treated like missing records for deletion.
        raise ToolExecutionError("RECORD_NOT_FOUND", "The record was not found.")
    return record


class DeleteRecordTool(BaseTool):
    name = "delete_record"
    description = (
        "Soft-delete one active record owned by the current user. This is a HIGH-risk action "
        "and always requires approval by a different active ADMIN or OPERATOR before execution."
    )
    args_model = DeleteRecordArgs
    permission = Permission.RECORDS_DELETE
    risk_level = RiskLevel.HIGH
    category = ToolCategory.DELETE
    requires_approval = True
    default_enabled = False

    def preflight(self, ctx: ToolContext, args: DeleteRecordArgs) -> None:
        resolve_delete_target(ctx.db, ctx.user_id, args.record_id)

    def run(self, ctx: ToolContext, args: DeleteRecordArgs) -> dict[str, Any]:
        record = resolve_delete_target(ctx.db, ctx.user_id, args.record_id, lock=True)
        record.deleted_at = utcnow()
        ctx.db.flush()
        ctx.db.refresh(record)
        return {
            "deleted": True,
            "record": record_summary(record),
            "deleted_at": record.deleted_at.isoformat(),
        }
