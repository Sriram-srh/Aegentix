"""Unit tests for security primitives and session configuration helpers."""

from __future__ import annotations

from datetime import timedelta

import jwt
import pytest

from app.agents.checkpointer import postgres_conninfo, resolve_checkpoint_backend
from app.core.config import Settings
from app.core.exceptions import AuthError
from app.core.permissions import Permission, has_permission, is_reviewer, permissions_for_role
from app.core.security import (
    constant_time_equals,
    create_access_token,
    decode_access_token,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.core.time import utcnow
from app.models.enums import Role


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "jwt_secret_key": "unit-test-secret-0123456789abcdef-0123456789abcdef",
        "environment": "test",
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


class TestPasswordHashing:
    def test_hash_is_salted_and_verifies(self) -> None:
        first = hash_password("Correct-Horse-9-Battery")
        second = hash_password("Correct-Horse-9-Battery")
        assert first != second
        assert "Correct-Horse" not in first
        assert verify_password("Correct-Horse-9-Battery", first) is True
        assert verify_password("wrong password", first) is False

    @pytest.mark.parametrize("bad_hash", ["", "not-a-hash", "$2b$12$invalid", None, 12345])
    def test_malformed_hash_never_raises(self, bad_hash: object) -> None:
        assert verify_password("anything", bad_hash) is False  # type: ignore[arg-type]

    def test_needs_rehash_never_raises(self) -> None:
        assert needs_rehash(hash_password("Correct-Horse-9-Battery")) is False
        assert needs_rehash("garbage") is False


class TestJWT:
    def test_round_trip_has_no_secret_material(self) -> None:
        settings = make_settings()
        token, expires_in = create_access_token(42, settings)
        assert expires_in == settings.access_token_expire_seconds
        assert decode_access_token(token, settings) == 42
        claims = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
        assert claims["sub"] == "42"
        assert claims["type"] == "access"
        assert "jti" in claims and "exp" in claims and "iat" in claims
        assert "password" not in claims
        assert "role" not in claims  # roles are always re-read from the DB

    def test_expired_token_is_rejected(self) -> None:
        settings = make_settings()
        token, _ = create_access_token(1, settings, now=utcnow() - timedelta(hours=2))
        with pytest.raises(AuthError) as exc:
            decode_access_token(token, settings)
        assert exc.value.code == "TOKEN_EXPIRED"

    def test_tampered_signature_is_rejected(self) -> None:
        settings = make_settings()
        token, _ = create_access_token(1, settings)
        header, payload, signature = token.split(".")
        tampered = ".".join([header, payload, signature[:-2] + ("AA" if signature[-2:] != "AA" else "BB")])
        with pytest.raises(AuthError) as exc:
            decode_access_token(tampered, settings)
        assert exc.value.code == "INVALID_TOKEN"

    def test_wrong_secret_and_alg_none_are_rejected(self) -> None:
        token, _ = create_access_token(1, make_settings())
        with pytest.raises(AuthError):
            decode_access_token(
                token, make_settings(jwt_secret_key="another-secret-0123456789abcdef-0123456789ab")
            )
        none_token = jwt.encode(
            {"sub": "1", "type": "access", "iat": 1, "exp": 9999999999}, key="", algorithm="none"
        )
        with pytest.raises(AuthError):
            decode_access_token(none_token, make_settings())

    def test_refresh_or_other_token_type_rejected(self) -> None:
        settings = make_settings()
        now = int(utcnow().timestamp())
        token = jwt.encode(
            {"sub": "1", "type": "refresh", "iat": now, "exp": now + 600},
            settings.jwt_secret_key,
            algorithm=settings.jwt_algorithm,
        )
        with pytest.raises(AuthError) as exc:
            decode_access_token(token, settings)
        assert exc.value.code == "INVALID_TOKEN"

    @pytest.mark.parametrize("subject", ["abc", "-1", "", "1.5"])
    def test_non_numeric_subject_rejected(self, subject: str) -> None:
        settings = make_settings()
        now = int(utcnow().timestamp())
        token = jwt.encode(
            {"sub": subject, "type": "access", "iat": now, "exp": now + 600},
            settings.jwt_secret_key,
            algorithm=settings.jwt_algorithm,
        )
        with pytest.raises(AuthError):
            decode_access_token(token, settings)


class TestHelpersAndSettings:
    def test_constant_time_equals(self) -> None:
        assert constant_time_equals("abc", "abc") is True
        assert constant_time_equals("abc", "abd") is False
        assert constant_time_equals("", "") is False
        assert constant_time_equals(None, "abc") is False
        assert constant_time_equals("abc", None) is False

    def test_production_forces_secure_cookies(self) -> None:
        settings = make_settings(environment="production", cookie_secure=False)
        assert settings.cookie_secure_effective is True
        assert make_settings().cookie_secure_effective is False

    def test_postgres_conninfo_strips_driver_suffix(self) -> None:
        settings = make_settings(database_url="postgresql+psycopg://user:pw@localhost:5432/db")
        info = postgres_conninfo(settings)
        assert info.startswith("postgresql://")
        assert "+psycopg" not in info
        assert resolve_checkpoint_backend(settings) == "postgres"

    def test_postgres_conninfo_requires_postgres_url(self) -> None:
        with pytest.raises(ValueError):
            postgres_conninfo(make_settings(database_url="sqlite:///tmp.db"))

    def test_settings_requires_a_long_jwt_secret(self) -> None:
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            Settings(jwt_secret_key="too-short", environment="test")  # type: ignore[call-arg]

    def test_role_permission_matrix(self) -> None:
        assert has_permission(Role.VIEWER, Permission.RECORDS_READ)
        assert not has_permission(Role.VIEWER, Permission.RECORDS_CREATE)
        assert not has_permission(Role.VIEWER, Permission.APPROVALS_REVIEW)
        assert has_permission(Role.OPERATOR, Permission.RECORDS_DELETE)
        assert has_permission(Role.OPERATOR, Permission.APPROVALS_REVIEW)
        assert not has_permission(Role.OPERATOR, Permission.USERS_MANAGE)
        assert not has_permission(Role.OPERATOR, Permission.TOOLS_MANAGE)
        assert not has_permission(Role.OPERATOR, Permission.AUDIT_READ)
        assert has_permission(Role.ADMIN, Permission.USERS_MANAGE)
        assert has_permission(Role.ADMIN, Permission.TOOLS_MANAGE)
        assert has_permission(Role.ADMIN, Permission.AUDIT_READ)
        assert has_permission(Role.ADMIN, "records:read")
        assert not has_permission(Role.ADMIN, "unknown:permission")
        assert not has_permission(None, Permission.RECORDS_READ)
        assert not has_permission("SUPERUSER", Permission.RECORDS_READ)
        assert permissions_for_role(None) == frozenset()
        assert is_reviewer(Role.ADMIN) and is_reviewer("operator") and not is_reviewer(Role.VIEWER)
