"""User and admin user-management schemas."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, StrictBool, model_validator

from app.models.enums import Role


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    role: Role
    is_active: bool
    created_at: datetime
    updated_at: datetime


class UserUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role | None = None
    is_active: StrictBool | None = None

    @model_validator(mode="after")
    def require_change(self) -> UserUpdateRequest:
        if self.role is None and self.is_active is None:
            raise ValueError("Provide at least one of role or is_active.")
        return self
