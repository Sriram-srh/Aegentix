"""Approval request schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.models.enums import ApprovalStatus, ExecutionStatus, RiskLevel


class ApprovalOut(BaseModel):
    id: int
    execution_id: int
    requested_by: int
    requested_by_username: str | None = None
    action_type: str
    action_payload: dict[str, Any]
    payload_hash: str
    risk_level: RiskLevel
    reason: str | None = None
    target_resource: str | None = None
    status: ApprovalStatus
    reviewed_by: int | None = None
    reviewed_by_username: str | None = None
    reviewed_at: datetime | None = None
    expires_at: datetime
    executed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ApprovalDecisionResponse(BaseModel):
    approval: ApprovalOut
    execution_id: int
    execution_status: ExecutionStatus
    response: str | None = None
