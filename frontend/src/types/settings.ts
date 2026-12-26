/** Public runtime settings contract (mirrors backend/app/schemas/settings.py). */

export interface PublicSettings {
  app_name: string;
  app_version: string;
  environment: string;
  approval_ttl_minutes: number;
  access_token_expire_minutes: number;
  agent_max_iterations: number;
  tool_timeout_seconds: number;
  llm_provider: string;
  llm_model: string;
  llm_timeout_seconds: number;
  chat_request_max_chars: number;
  record_title_max: number;
  record_content_max: number;
  record_category_max: number;
  rate_limit_enabled: boolean;
  rate_limit_window_seconds: number;
  rate_limit_auth_per_minute: number;
  rate_limit_agent_per_minute: number;
  rate_limit_approvals_per_minute: number;
  rate_limit_default_per_minute: number;
  cookie_secure: boolean;
  checkpoint_backend: string;
}
