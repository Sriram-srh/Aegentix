"""Audit log schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    execution_id: int | None = None
    user_id: int | None = None
    event_type: str
    outcome: str
    resource_type: str | None = None
    resource_id: str | None = None
    event_details: dict[str, Any] | None = None
    created_at: datetime
