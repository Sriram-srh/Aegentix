"""Application configuration.

All secrets and deployment-specific values are read from environment variables
(or a local, git-ignored .env file). No credentials are hardcoded here.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the AEGENTIX backend."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_name: str = "AEGENTIX"
    app_version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"

    # Database
    database_url: str = "postgresql+psycopg://aegentix_app:change-me@localhost:5432/aegentix"
    migration_database_url: str | None = None
    db_echo: bool = False
    sqlite_testing: bool = False

    # Authentication / JWT
    jwt_secret_key: str = Field(min_length=32)
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    access_token_expire_minutes: int = Field(default=30, ge=5, le=240)
    cookie_name: str = "aegentix_access_token"
    cookie_secure: bool = False
    cookie_samesite: Literal["strict", "lax", "none"] = "strict"
    csrf_cookie_name: str = "aegentix_csrf_token"
    csrf_header_name: str = "X-CSRF-Token"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Approval and agent limits
    approval_ttl_minutes: int = Field(default=30, ge=1, le=1440)
    agent_max_iterations: int = Field(default=6, ge=1, le=20)
    tool_timeout_seconds: int = Field(default=10, ge=1, le=120)

    # LLM provider
    llm_provider: Literal["ollama"] = "ollama"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen3:4b"
    llm_timeout_seconds: float = Field(default=300.0, ge=1.0, le=600.0)
    llm_temperature: float = Field(default=0.0, ge=0.0, le=1.0)
    # Local Qwen3 4B works reliably with Ollama thinking disabled: the whole
    # token budget goes to the JSON decision and turns finish much faster. Set
    # LLM_REASONING=true only for thinking models when you want extra reasoning
    # and can tolerate a much larger latency; LLM_MAX_TOKENS bounds the combined
    # reasoning + answer tokens. Non-thinking models (e.g. llama3.2:3b) require
    # LLM_REASONING=false because Ollama rejects the thinking flag for them.
    llm_reasoning: bool = False
    llm_max_tokens: int = Field(default=4096, ge=32, le=8192)

    # Input / record limits
    chat_request_max_chars: int = Field(default=4000, ge=100, le=20000)
    record_title_max: int = Field(default=200, ge=10, le=500)
    record_content_max: int = Field(default=20000, ge=100, le=200000)
    record_category_max: int = Field(default=100, ge=10, le=200)

    # Checkpointer persistence
    checkpoint_backend: Literal["auto", "postgres", "sqlite"] = "auto"
    checkpoint_sqlite_path: str | None = None

    # Rate limiting (in-memory, single worker MVP)
    rate_limit_enabled: bool = True
    rate_limit_window_seconds: int = Field(default=60, ge=1, le=3600)
    rate_limit_auth_per_minute: int = Field(default=20, ge=1, le=10000)
    rate_limit_agent_per_minute: int = Field(default=30, ge=1, le=10000)
    rate_limit_approvals_per_minute: int = Field(default=30, ge=1, le=10000)
    rate_limit_default_per_minute: int = Field(default=120, ge=1, le=10000)

    # Startup
    seed_on_startup: bool = True
    auto_setup_checkpointer: bool = True

    @field_validator("cookie_samesite")
    @classmethod
    def _validate_cookie_samesite(cls, value: str) -> str:
        if value == "none":
            return value
        return value

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cookie_secure_effective(self) -> bool:
        return self.cookie_secure or self.is_production

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def effective_migration_url(self) -> str:
        return self.migration_database_url or self.database_url

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def access_token_expire_seconds(self) -> int:
        return self.access_token_expire_minutes * 60


@lru_cache
def get_settings() -> Settings:
    """Return cached settings loaded from the environment."""
    return Settings()  # type: ignore[call-arg]


def clear_settings_cache() -> None:
    """Clear cached settings (used by tests and CLI reloads)."""
    get_settings.cache_clear()
