"""Authentication request/response schemas."""

from __future__ import annotations

import re

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.user import UserOut

_USERNAME_RE = re.compile(r"^[a-z0-9_.-]{3,50}$")


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not _USERNAME_RE.fullmatch(normalized):
            raise ValueError(
                "Username must be 3-50 characters using lowercase letters, numbers, dot, dash or underscore."
            )
        return normalized

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if not value.strip() or len(value.encode("utf-8")) > 256:
            raise ValueError("Password must be between 12 and 128 characters and not blank.")
        if value != value.strip():
            raise ValueError("Password must not begin or end with whitespace.")
        return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("username")
    @classmethod
    def normalize_identifier(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not normalized:
            raise ValueError("Username or email is required.")
        return normalized


class AuthResponse(BaseModel):
    user: UserOut
    csrf_token: str
    expires_in: int


class MeResponse(BaseModel):
    user: UserOut
    csrf_token: str | None = None
    auth_method: str | None = None


class LogoutResponse(BaseModel):
    message: str = "Signed out."
