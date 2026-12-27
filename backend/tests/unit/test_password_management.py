"""Unit tests for password management schemas and JWT token_version claims."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.exceptions import AuthError
from app.core.security import (
    create_access_token,
    decode_access_token_claims,
    hash_password,
    verify_password,
)
from app.schemas.password_reset import ChangePasswordRequest, ResetPasswordRequest

_SETTINGS = Settings(
    environment="test",
    jwt_secret_key="aegentix-unit-test-secret-0123456789abcdef",
    sqlite_testing=True,
)


def test_access_token_embeds_and_validates_token_version() -> None:
    token, _ = create_access_token(42, _SETTINGS, token_version=3)
    user_id, tv = decode_access_token_claims(token, _SETTINGS)
    assert user_id == 42
    assert tv == 3


def test_access_token_rejects_invalid_token() -> None:
    with pytest.raises(AuthError):
        decode_access_token_claims("not.a.jwt", _SETTINGS)


def test_argon2id_password_hashing_roundtrip() -> None:
    hashed = hash_password("Testing@1122")
    assert hashed.startswith("$argon2")
    assert verify_password("Testing@1122", hashed) is True
    assert verify_password("WrongPassword@1", hashed) is False


def test_change_password_schema_enforces_length_and_whitespace() -> None:
    with pytest.raises(ValidationError):
        ChangePasswordRequest(current_password="Testing@1122", new_password="short")
    with pytest.raises(ValidationError):
        ChangePasswordRequest(
            current_password="Testing@1122",
            new_password=" LeadingSpace123",
        )
    req = ChangePasswordRequest(
        current_password="Testing@1122",
        new_password="NewSecurePassword@2026",
    )
    assert req.new_password == "NewSecurePassword@2026"


def test_reset_password_schema_rejects_short_token() -> None:
    with pytest.raises(ValidationError):
        ResetPasswordRequest(token="too-short", new_password="NewSecurePassword@2026")
