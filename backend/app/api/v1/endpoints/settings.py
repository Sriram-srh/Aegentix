"""Read-only, non-secret runtime settings endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.agents.checkpointer import resolve_checkpoint_backend
from app.api.deps import get_current_user, get_runtime
from app.core.runtime import Runtime
from app.models.user import User
from app.schemas.settings import PublicSettingsOut

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=PublicSettingsOut)
def get_public_settings(
    runtime: Runtime = Depends(get_runtime),
    current_user: User = Depends(get_current_user),
) -> PublicSettingsOut:
    s = runtime.settings
    return PublicSettingsOut(
        app_name=s.app_name,
        app_version=s.app_version,
        environment=s.environment,
        approval_ttl_minutes=s.approval_ttl_minutes,
        access_token_expire_minutes=s.access_token_expire_minutes,
        agent_max_iterations=s.agent_max_iterations,
        tool_timeout_seconds=s.tool_timeout_seconds,
        llm_provider=s.llm_provider,
        llm_model=s.ollama_model,
        llm_timeout_seconds=s.llm_timeout_seconds,
        chat_request_max_chars=s.chat_request_max_chars,
        record_title_max=s.record_title_max,
        record_content_max=s.record_content_max,
        record_category_max=s.record_category_max,
        rate_limit_enabled=s.rate_limit_enabled,
        rate_limit_window_seconds=s.rate_limit_window_seconds,
        rate_limit_auth_per_minute=s.rate_limit_auth_per_minute,
        rate_limit_agent_per_minute=s.rate_limit_agent_per_minute,
        rate_limit_approvals_per_minute=s.rate_limit_approvals_per_minute,
        rate_limit_default_per_minute=s.rate_limit_default_per_minute,
        cookie_secure=s.cookie_secure_effective,
        checkpoint_backend=resolve_checkpoint_backend(s),
    )
