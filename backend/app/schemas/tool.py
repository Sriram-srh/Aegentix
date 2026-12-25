"""Tool registry schemas."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, StrictBool

from app.models.enums import RiskLevel, ToolCategory


class ToolOut(BaseModel):
    id: int
    tool_name: str
    description: str
    required_permission: str
    risk_level: RiskLevel
    category: ToolCategory
    requires_approval: bool
    is_enabled: bool
    created_at: datetime
    updated_at: datetime


class ToolUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_enabled: StrictBool
