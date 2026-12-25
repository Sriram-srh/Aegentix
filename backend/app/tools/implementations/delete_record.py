"""delete_record – soft-delete one of the user's records after human approval."""

from __future__ import annotations

from typing import Any

from pydantic import Field

from app.core.permissions import Permission
from app.core.time import utcnow
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext, ToolExecutionError
from app.tools.implementations._common import record_summary


class DeleteRecordArgs(ToolArguments):
    record_id: int = Field(gt=0)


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

    def run(self, ctx: ToolContext, args: DeleteRecordArgs) -> dict[str, Any]:
        record = (
            ctx.db.query(Record)
            .filter(
                Record.id == args.record_id,
                Record.owner_id == ctx.user_id,
                Record.deleted_at.is_(None),
            )
            .one_or_none()
        )
        if record is None:
            raise ToolExecutionError("RECORD_NOT_FOUND", "The record was not found.")
        record.deleted_at = utcnow()
        ctx.db.flush()
        ctx.db.refresh(record)
        return {
            "deleted": True,
            "record": record_summary(record),
            "deleted_at": record.deleted_at.isoformat(),
        }
