"""Agent chat, session and execution schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import ApprovalStatus, ExecutionStatus, RiskLevel, ToolExecutionStatus
from app.schemas.approval import ApprovalOut


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=20000)
    session_id: int | None = Field(default=None, gt=0)


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_name: str
    status: str
    created_at: datetime
    updated_at: datetime


class SessionDetail(SessionOut):
    pass


class ToolExecutionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    execution_id: int
    approval_id: int | None = None
    tool_name: str
    arguments: dict[str, Any]
    result: dict[str, Any] | None = None
    status: ToolExecutionStatus
    risk_level: RiskLevel
    requires_approval: bool
    error_code: str | None = None
    error_message: str | None = None
    started_at: datetime
    completed_at: datetime | None = None


class ExecutionSummary(BaseModel):
    id: int
    session_id: int
    request: str
    execution_status: ExecutionStatus
    error_code: str | None = None
    started_at: datetime
    completed_at: datetime | None = None


class ExecutionDetail(ExecutionSummary):
    response: str | None = None
    tool_executions: list[ToolExecutionOut] = Field(default_factory=list)
    approvals: list[ApprovalOut] = Field(default_factory=list)


class ChatResponse(BaseModel):
    execution_id: int
    session_id: int
    status: ExecutionStatus
    response: str | None = None
    error_code: str | None = None
    approval: ApprovalOut | None = None


class ApprovalSummary(BaseModel):
    """Compact pending approval info embedded in execution summaries."""

    id: int
    status: ApprovalStatus
    risk_level: RiskLevel
    target_resource: str | None = None
