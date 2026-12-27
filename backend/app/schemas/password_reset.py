"""Password management schemas: change password, forgot/reset password, admin review."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _validate_new_password(value: str) -> str:
    if not value.strip() or len(value.encode("utf-8")) > 256:
        raise ValueError("Password must be between 12 and 128 characters and not blank.")
    if value != value.strip():
        raise ValueError("Password must not begin or end with whitespace.")
    return value


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, value: str) -> str:
        return _validate_new_password(value)


class ChangePasswordResponse(BaseModel):
    message: str = "Password changed. Please sign in again with your new password."


class ForgotPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identifier: str = Field(min_length=3, max_length=255)
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("identifier")
    @classmethod
    def normalize_identifier(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not normalized:
            raise ValueError("Username or email is required.")
        return normalized

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ForgotPasswordResponse(BaseModel):
    message: str = (
        "If an active account matches that identifier, a password reset request "
        "has been sent to administrators."
    )


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("token")
    @classmethod
    def normalize_token(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Reset token is required.")
        return cleaned

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, value: str) -> str:
        return _validate_new_password(value)


class ResetPasswordResponse(BaseModel):
    message: str = "Your password has been reset. You can now sign in with your new password."


class RejectPasswordResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=500)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class PasswordResetRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    username: str
    user_role: str
    status: str
    reason: str | None = None
    created_at: datetime
    reviewed_by: int | None = None
    reviewed_by_username: str | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None
    token_expires_at: datetime | None = None
    token_used_at: datetime | None = None


class ApprovePasswordResetResponse(BaseModel):
    request: PasswordResetRequestOut
    reset_token: str
    reset_path: str
    expires_at: datetime
