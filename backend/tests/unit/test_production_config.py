"""Unit tests for production configuration startup validation."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_production_rejects_placeholder_jwt_secret() -> None:
    with pytest.raises(ValidationError, match="JWT_SECRET_KEY"):
        Settings(
            environment="production",
            jwt_secret_key="change-me-please-0123456789abcdef012345",
            database_url="postgresql+psycopg://aegentix:StrongPass123@db:5432/aegentix",
        )


def test_production_rejects_sqlite_database() -> None:
    with pytest.raises(ValidationError, match="SQLite"):
        Settings(
            environment="production",
            jwt_secret_key="prod-secret-0123456789abcdef-0123456789abcdef",
            database_url="sqlite:///./aegentix.db",
        )


def test_production_rejects_wildcard_cors() -> None:
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(
            environment="production",
            jwt_secret_key="prod-secret-0123456789abcdef-0123456789abcdef",
            database_url="postgresql+psycopg://aegentix:StrongPass123@db:5432/aegentix",
            cors_origins="*",
        )


def test_production_accepts_valid_hardened_settings() -> None:
    s = Settings(
        environment="production",
        jwt_secret_key="prod-secret-0123456789abcdef-0123456789abcdef",
        database_url="postgresql+psycopg://aegentix:StrongPass123@db:5432/aegentix",
        cors_origins="https://aegentix.example.com",
    )
    assert s.is_production is True
    assert s.cookie_secure_effective is True


def test_neon_postgres_url_is_normalized_to_psycopg() -> None:
    s = Settings(
        environment="production",
        jwt_secret_key="prod-secret-0123456789abcdef-0123456789abcdef",
        database_url="postgresql://neondb_owner:StrongPass123@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require",
        cors_origins="https://aegentix.vercel.app",
    )
    assert s.database_url.startswith("postgresql+psycopg://")
    assert "sslmode=require" in s.database_url
