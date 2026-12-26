import type { Page } from '../types/api';
import type { ApprovalOut } from '../types/approval';
import type { AuditLogOut } from '../types/audit';
import type { DashboardSummary } from '../types/dashboard';
import type { ExecutionDetail, ExecutionSummary } from '../types/execution';
import type { PublicSettings } from '../types/settings';
import type { ToolOut } from '../types/tool';
import type { User } from '../types/user';

export function pageOf<T>(items: T[], overrides: Partial<Page<T>> = {}): Page<T> {
  const pageSize = overrides.page_size ?? 10;
  const total = overrides.total ?? items.length;
  return {
    items,
    total,
    page: overrides.page ?? 1,
    page_size: pageSize,
    pages: overrides.pages ?? Math.max(1, Math.ceil(total / pageSize)),
  };
}

export const FUTURE = '2099-01-01T00:00:00Z';

export function makeApproval(overrides: Partial<ApprovalOut> = {}): ApprovalOut {
  return {
    id: 42,
    execution_id: 7,
    requested_by: 2,
    requested_by_username: 'maya.operator',
    action_type: 'delete_record',
    action_payload: { tool_name: 'delete_record', arguments: { record_id: 9 } },
    payload_hash: '9f2c41d0e7a3b5c6d7e8f90123456789abcdef0123456789abcdef0123456789',
    risk_level: 'HIGH',
    reason: 'Obsolete vendor draft',
    target_resource: 'record:9',
    status: 'PENDING',
    reviewed_by: null,
    reviewed_by_username: null,
    reviewed_at: null,
    expires_at: FUTURE,
    executed_at: null,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

export function makeExecutionSummary(overrides: Partial<ExecutionSummary> = {}): ExecutionSummary {
  return {
    id: 7,
    session_id: 3,
    request: 'Delete my onboarding notes record.',
    execution_status: 'COMPLETED',
    error_code: null,
    started_at: '2026-12-25T10:00:00Z',
    completed_at: '2026-12-25T10:00:02Z',
    ...overrides,
  };
}

export function makeExecutionDetail(overrides: Partial<ExecutionDetail> = {}): ExecutionDetail {
  const summary = makeExecutionSummary();
  return {
    ...summary,
    response: 'The record was deleted after approval.',
    tool_executions: [],
    approvals: [],
    ...overrides,
  };
}

export function makeTool(overrides: Partial<ToolOut> = {}): ToolOut {
  return {
    id: 1,
    tool_name: 'search_records',
    description: 'Search records owned by the current user.',
    required_permission: 'records:read',
    risk_level: 'LOW',
    category: 'READ',
    requires_approval: false,
    is_enabled: true,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

export const TOOLS: ToolOut[] = [
  makeTool(),
  makeTool({
    id: 2,
    tool_name: 'search_knowledge',
    description: 'Search shared knowledge articles.',
    risk_level: 'LOW',
    category: 'READ',
  }),
  makeTool({
    id: 3,
    tool_name: 'create_record',
    description: 'Create a record owned by the user.',
    required_permission: 'records:create',
    risk_level: 'MEDIUM',
    category: 'CREATE',
  }),
  makeTool({
    id: 4,
    tool_name: 'delete_record',
    description: 'Delete a record owned by the user.',
    required_permission: 'records:delete',
    risk_level: 'HIGH',
    category: 'DELETE',
    requires_approval: true,
    is_enabled: false,
  }),
];

export function makeUserRow(overrides: Partial<User> = {}): User {
  return {
    id: 2,
    username: 'maya.operator',
    email: 'maya@example.com',
    role: 'OPERATOR',
    is_active: true,
    created_at: '2026-12-20T09:00:00Z',
    updated_at: '2026-12-20T09:00:00Z',
    ...overrides,
  };
}

export function makeAuditLog(overrides: Partial<AuditLogOut> = {}): AuditLogOut {
  return {
    id: 1,
    execution_id: 7,
    user_id: 1,
    event_type: 'agent_execution_completed',
    outcome: 'SUCCESS',
    resource_type: 'execution',
    resource_id: '7',
    event_details: { status: 'COMPLETED' },
    created_at: '2026-12-25T10:00:02Z',
    ...overrides,
  };
}

export const SETTINGS: PublicSettings = {
  app_name: 'AEGENTIX',
  app_version: '0.1.0',
  environment: 'development',
  approval_ttl_minutes: 30,
  access_token_expire_minutes: 30,
  agent_max_iterations: 6,
  tool_timeout_seconds: 10,
  llm_provider: 'ollama',
  llm_model: 'qwen3:4b',
  llm_timeout_seconds: 300,
  chat_request_max_chars: 4000,
  record_title_max: 200,
  record_content_max: 20000,
  record_category_max: 100,
  rate_limit_enabled: true,
  rate_limit_window_seconds: 60,
  rate_limit_auth_per_minute: 20,
  rate_limit_agent_per_minute: 30,
  rate_limit_approvals_per_minute: 30,
  rate_limit_default_per_minute: 120,
  cookie_secure: false,
  checkpoint_backend: 'postgres',
};

export function makeDashboardSummary(overrides: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    role: 'ADMIN',
    my_executions_total: 12,
    my_executions_completed: 7,
    my_executions_pending_approval: 2,
    my_executions_blocked_or_failed: 1,
    my_executions_rejected: 1,
    my_executions_expired: 1,
    my_records_count: 4,
    pending_approvals_for_me: 1,
    knowledge_articles_count: 6,
    tools_enabled: 5,
    tools_total: 6,
    recent_executions: [makeExecutionSummary()],
    recent_pending_approvals: [makeApproval()],
    can_review_approvals: true,
    can_manage_tools: true,
    can_manage_users: true,
    can_read_audit: true,
    ...overrides,
  };
}
