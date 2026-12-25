"""Code-defined tool registry. This mapping is the single source of tool metadata."""

from __future__ import annotations

from app.tools.base import BaseTool, ToolSpec
from app.tools.implementations import (
    CreateRecordTool,
    DeleteRecordTool,
    GetRecordDetailsTool,
    SearchKnowledgeTool,
    SearchRecordsTool,
    UpdateRecordTool,
)

_TOOL_CLASSES: tuple[type[BaseTool], ...] = (
    SearchRecordsTool,
    GetRecordDetailsTool,
    SearchKnowledgeTool,
    CreateRecordTool,
    UpdateRecordTool,
    DeleteRecordTool,
)

_TOOLS: dict[str, BaseTool] = {cls.name: cls() for cls in _TOOL_CLASSES}

# Stable display order for UIs and prompts.
TOOL_ORDER: tuple[str, ...] = tuple(cls.name for cls in _TOOL_CLASSES)


def all_tool_names() -> tuple[str, ...]:
    return TOOL_ORDER


def all_tool_specs() -> list[ToolSpec]:
    return [_TOOLS[name].spec() for name in TOOL_ORDER]


def get_tool(name: str) -> BaseTool | None:
    """Return a registered tool by exact name, or None for unknown tools."""
    return _TOOLS.get(name)


def require_tool(name: str) -> BaseTool:
    tool = get_tool(name)
    if tool is None:
        raise KeyError(f"Unknown tool: {name}")
    return tool
