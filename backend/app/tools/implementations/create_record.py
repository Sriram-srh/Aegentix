"""create_record – create a new record owned by the authenticated user."""

from __future__ import annotations

from typing import Any

from pydantic import Field

from app.core.permissions import Permission
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext, ToolExecutionError
from app.tools.implementations._common import record_detail


class CreateRecordArgs(ToolArguments):
    title: str = Field(min_length=1, max_length=500)
    content: str = Field(default="", max_length=200000)
    category: str = Field(default="general", min_length=1, max_length=200)


class CreateRecordTool(BaseTool):
    name = "create_record"
    description = (
        "Create a new active record owned by the current user with a title, optional content "
        "and optional category. Ownership is always set by the backend."
    )
    args_model = CreateRecordArgs
    permission = Permission.RECORDS_CREATE
    risk_level = RiskLevel.MEDIUM
    category = ToolCategory.CREATE

    def run(self, ctx: ToolContext, args: CreateRecordArgs) -> dict[str, Any]:
        settings = ctx.settings
        if len(args.title) > settings.record_title_max:
            raise ToolExecutionError("VALIDATION_ERROR", "The record title is too long.")
        if len(args.content) > settings.record_content_max:
            raise ToolExecutionError("VALIDATION_ERROR", "The record content is too long.")
        if len(args.category) > settings.record_category_max:
            raise ToolExecutionError("VALIDATION_ERROR", "The record category is too long.")
        record = Record(
            owner_id=ctx.user_id,
            title=args.title,
            content=args.content,
            category=args.category,
        )
        ctx.db.add(record)
        ctx.db.flush()
        ctx.db.refresh(record)
        return {"record": record_detail(record)}
