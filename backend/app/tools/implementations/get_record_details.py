"""get_record_details – read one of the current user's active records."""

from __future__ import annotations

from typing import Any

from pydantic import Field

from app.core.permissions import Permission
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext, ToolExecutionError
from app.tools.implementations._common import record_detail


class GetRecordDetailsArgs(ToolArguments):
    record_id: int = Field(gt=0)


class GetRecordDetailsTool(BaseTool):
    name = "get_record_details"
    description = (
        "Get the full title, content and category of one record owned by the current user. "
        "Records owned by other users, deleted records and missing records return not found."
    )
    args_model = GetRecordDetailsArgs
    permission = Permission.RECORDS_READ
    risk_level = RiskLevel.LOW
    category = ToolCategory.READ

    def run(self, ctx: ToolContext, args: GetRecordDetailsArgs) -> dict[str, Any]:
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
            # Deliberately does not distinguish another user's record from a missing one.
            raise ToolExecutionError("RECORD_NOT_FOUND", "The record was not found.")
        return {"record": record_detail(record)}
