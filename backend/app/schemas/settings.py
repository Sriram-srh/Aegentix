"""Read-only, non-secret runtime settings exposed to the UI."""

from __future__ import annotations

from pydantic import BaseModel


class PublicSettingsOut(BaseModel):
    app_name: str
    app_version: str
    environment: str
    approval_ttl_minutes: int
    access_token_expire_minutes: int
    agent_max_iterations: int
    tool_timeout_seconds: int
    llm_provider: str
    llm_model: str
    llm_timeout_seconds: float
    chat_request_max_chars: int
    record_title_max: int
    record_content_max: int
    record_category_max: int
    rate_limit_enabled: bool
    rate_limit_window_seconds: int
    rate_limit_auth_per_minute: int
    rate_limit_agent_per_minute: int
    rate_limit_approvals_per_minute: int
    rate_limit_default_per_minute: int
    cookie_secure: bool
    checkpoint_backend: str
