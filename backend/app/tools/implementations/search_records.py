"""search_records – search only the authenticated user's active records."""

from __future__ import annotations

from typing import Any

from pydantic import Field

from app.core.permissions import Permission
from app.models.enums import RiskLevel, ToolCategory
from app.models.record import Record
from app.tools.base import BaseTool, ToolArguments, ToolContext
from app.tools.implementations._common import record_summary, text_search_clause


class SearchRecordsArgs(ToolArguments):
    query: str | None = Field(default=None, max_length=200)
    category: str | None = Field(default=None, max_length=100)
    limit: int = Field(default=10, ge=1, le=20)


class SearchRecordsTool(BaseTool):
    name = "search_records"
    description = (
        "Search the current user's own active records by optional keywords and/or category. "
        "Returns record summaries only. Deleted records and other users' records are never returned."
    )
    args_model = SearchRecordsArgs
    permission = Permission.RECORDS_READ
    risk_level = RiskLevel.LOW
    category = ToolCategory.READ

    def run(self, ctx: ToolContext, args: SearchRecordsArgs) -> dict[str, Any]:
        query = ctx.db.query(Record).filter(
            Record.owner_id == ctx.user_id,
            Record.deleted_at.is_(None),
        )
        if args.query:
            query = query.filter(
                text_search_clause(args.query, [Record.title, Record.content, Record.category])
            )
        if args.category:
            query = query.filter(Record.category == args.category)
        rows = query.order_by(Record.updated_at.desc(), Record.id.desc()).limit(args.limit).all()
        return {"records": [record_summary(record) for record in rows], "count": len(rows)}
