"""update_record – update one of the authenticated user's active records."""

from __future__ import annotations

from typing import Any

from pydantic import Field, model_validator

from app.core.permissions import Permission
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext, ToolExecutionError
from app.tools.implementations._common import record_detail


class UpdateRecordArgs(ToolArguments):
    record_id: int = Field(gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=500)
    content: str | None = Field(default=None, max_length=200000)
    category: str | None = Field(default=None, min_length=1, max_length=200)

    @model_validator(mode="after")
    def require_change(self) -> UpdateRecordArgs:
        if self.title is None and self.content is None and self.category is None:
            raise ValueError("At least one of title, content or category must be provided.")
        return self


class UpdateRecordTool(BaseTool):
    name = "update_record"
    description = (
        "Update the title, content and/or category of an active record owned by the current user. "
        "The record_id must belong to the current user; other fields are left unchanged."
    )
    args_model = UpdateRecordArgs
    permission = Permission.RECORDS_UPDATE
    risk_level = RiskLevel.MEDIUM
    category = ToolCategory.UPDATE

    def run(self, ctx: ToolContext, args: UpdateRecordArgs) -> dict[str, Any]:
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
        if args.title is not None:
            if len(args.title) > ctx.settings.record_title_max:
                raise ToolExecutionError("VALIDATION_ERROR", "The record title is too long.")
            record.title = args.title
        if args.content is not None:
            if len(args.content) > ctx.settings.record_content_max:
                raise ToolExecutionError("VALIDATION_ERROR", "The record content is too long.")
            record.content = args.content
        if args.category is not None:
            if len(args.category) > ctx.settings.record_category_max:
                raise ToolExecutionError("VALIDATION_ERROR", "The record category is too long.")
            record.category = args.category
        ctx.db.flush()
        ctx.db.refresh(record)
        return {"record": record_detail(record)}
