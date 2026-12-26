/**
 * Stateful in-browser mock of the AEGENTIX API for Playwright tests.
 *
 * Every request to `/api/v1/**` is intercepted and answered in-process, so the
 * end-to-end suite exercises the real React app, router, fetch client and CSRF
 * header logic without needing a backend, database or Ollama. The mock mirrors
 * the documented error envelope, paging shape, role checks and CSRF rules so
 * regressions in the frontend contract surface as test failures.
 */
import type { Page, Route } from '@playwright/test';
import type { ApprovalOut, ApprovalStatus } from '../src/types/approval';
import type { AuditLogOut } from '../src/types/audit';
import type {
  ChatResponse,
  ExecutionDetail,
  ExecutionStatus,
  SessionOut,
  ToolExecutionOut,
} from '../src/types/execution';
import type { PublicSettings } from '../src/types/settings';
import type { ToolOut } from '../src/types/tool';
import type { Role, User } from '../src/types/user';

export const PASSWORD = 'Correct-Horse-1!';
export const CSRF_TOKEN = 'csrf-e2e-token';

const T0 = '2026-12-25T10:00:00Z';
const FUTURE = '2099-01-01T00:00:00Z';

export interface RecordedRequest {
  method: string;
  path: string;
  search: string;
  csrf: string | null;
  body: unknown;
}

export interface MockBackendState {
  authenticated: boolean;
  user: User;
  csrf: string;
  users: User[];
  tools: ToolOut[];
  approvals: ApprovalOut[];
  executions: ExecutionDetail[];
  sessions: SessionOut[];
  auditLogs: AuditLogOut[];
  settings: PublicSettings;
  /** When set, the next POST /agent/chat fails with this error envelope (one-shot). */
  chatError: { status: number; code: string; message: string } | null;
  /** When set, the next POST /approvals/:id/approve returns 409 APPROVAL_EXPIRED (one-shot). */
  approvalConflict: 'expired' | 'decided' | null;
  /** Next login attempt fails with this message when set. */
  loginError: string | null;
  /** Response text for completed chat turns. */
  chatReply: string;
  calls: RecordedRequest[];
}

export interface MockBackendOptions {
  /** Signed-in role, or null for an unauthenticated visitor. Defaults to 'ADMIN'. */
  as?: Role | null;
  users?: User[];
  tools?: ToolOut[];
  approvals?: ApprovalOut[];
  executions?: ExecutionDetail[];
  sessions?: SessionOut[];
  auditLogs?: AuditLogOut[];
  settings?: Partial<PublicSettings>;
  chatReply?: string;
}

export function userOf(role: Role, overrides: Partial<User> = {}): User {
  const base: Record<Role, User> = {
    ADMIN: {
      id: 1,
      username: 'admin',
      email: 'admin@example.com',
      role: 'ADMIN',
      is_active: true,
      created_at: '2026-12-01T09:00:00Z',
      updated_at: '2026-12-01T09:00:00Z',
    },
    OPERATOR: {
      id: 2,
      username: 'maya.operator',
      email: 'maya@example.com',
      role: 'OPERATOR',
      is_active: true,
      created_at: '2026-12-02T09:00:00Z',
      updated_at: '2026-12-02T09:00:00Z',
    },
    VIEWER: {
      id: 3,
      username: 'victor.viewer',
      email: 'victor@example.com',
      role: 'VIEWER',
      is_active: true,
      created_at: '2026-12-03T09:00:00Z',
      updated_at: '2026-12-03T09:00:00Z',
    },
  };
  return { ...base[role], ...overrides };
}

export function toolsFixture(): ToolOut[] {
  const base = {
    created_at: T0,
    updated_at: T0,
    is_enabled: true,
    requires_approval: false,
  };
  return [
    {
      ...base,
      id: 1,
      tool_name: 'search_records',
      description: 'Search records owned by the current user.',
      required_permission: 'records:read',
      risk_level: 'LOW',
      category: 'READ',
    },
    {
      ...base,
      id: 2,
      tool_name: 'get_record_details',
      description: 'Read one record owned by the current user.',
      required_permission: 'records:read',
      risk_level: 'LOW',
      category: 'READ',
    },
    {
      ...base,
      id: 3,
      tool_name: 'search_knowledge',
      description: 'Search shared knowledge articles.',
      required_permission: 'knowledge:read',
      risk_level: 'LOW',
      category: 'READ',
    },
    {
      ...base,
      id: 4,
      tool_name: 'create_record',
      description: 'Create a record owned by the user.',
      required_permission: 'records:create',
      risk_level: 'MEDIUM',
      category: 'CREATE',
    },
    {
      ...base,
      id: 5,
      tool_name: 'update_record',
      description: 'Update a record owned by the user.',
      required_permission: 'records:update',
      risk_level: 'MEDIUM',
      category: 'UPDATE',
    },
    {
      ...base,
      id: 6,
      tool_name: 'delete_record',
      description: 'Soft-delete a record owned by the user.',
      required_permission: 'records:delete',
      risk_level: 'HIGH',
      category: 'DELETE',
      requires_approval: true,
      is_enabled: false,
    },
  ];
}

export function approvalFixture(overrides: Partial<ApprovalOut> = {}): ApprovalOut {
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
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

function toolRow(overrides: Partial<ToolExecutionOut> = {}): ToolExecutionOut {
  return {
    id: 1,
    execution_id: 14,
    approval_id: null,
    tool_name: 'search_knowledge',
    arguments: { query: 'onboarding' },
    result: { matches: 1 },
    status: 'EXECUTED',
    risk_level: 'LOW',
    requires_approval: false,
    error_code: null,
    error_message: null,
    started_at: T0,
    completed_at: '2026-12-25T10:00:01Z',
    ...overrides,
  };
}

export function executionFixture(overrides: Partial<ExecutionDetail> = {}): ExecutionDetail {
  return {
    id: 14,
    session_id: 4,
    request: 'Find onboarding notes.',
    execution_status: 'COMPLETED',
    error_code: null,
    started_at: '2026-12-25T10:00:00Z',
    completed_at: '2026-12-25T10:00:02Z',
    response: 'Found 2 matching records: Onboarding checklist and Welcome guide.',
    tool_executions: [toolRow()],
    approvals: [],
    ...overrides,
  };
}

export function auditFixture(overrides: Partial<AuditLogOut> = {}): AuditLogOut {
  return {
    id: 1,
    execution_id: 14,
    user_id: 1,
    event_type: 'agent_execution_completed',
    outcome: 'SUCCESS',
    resource_type: 'execution',
    resource_id: '14',
    event_details: { status: 'COMPLETED' },
    created_at: '2026-12-25T10:00:02Z',
    ...overrides,
  };
}

function defaultSettings(): PublicSettings {
  return {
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
}

function paginate<T>(
  items: T[],
  pageNumber: number,
  pageSize: number,
): { items: T[]; total: number; page: number; page_size: number; pages: number } {
  const safeSize = Number.isFinite(pageSize) && pageSize > 0 ? pageSize : 20;
  const safePage = Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    total: items.length,
    page: safePage,
    page_size: safeSize,
    pages: Math.max(1, Math.ceil(items.length / safeSize)),
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

async function fulfill(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  });
}

async function fail(route: Route, status: number, code: string, message: string): Promise<void> {
  await fulfill(route, status, { error: { code, message } });
}

export async function installMockBackend(
  page: Page,
  options: MockBackendOptions = {},
): Promise<{ state: MockBackendState }> {
  const as = options.as === undefined ? 'ADMIN' : options.as;
  const users = options.users ?? [userOf('ADMIN'), userOf('OPERATOR'), userOf('VIEWER')];
  const currentUser = as === null ? { ...userOf('VIEWER'), id: 0, username: 'guest' } : userOf(as);

  const awaitingTool = toolRow({
    id: 2,
    execution_id: 7,
    approval_id: 42,
    tool_name: 'delete_record',
    arguments: { record_id: 9 },
    result: null,
    status: 'AWAITING_APPROVAL',
    risk_level: 'HIGH',
    requires_approval: true,
    completed_at: null,
  });
  const pendingApproval = approvalFixture();
  const defaultExecutions: ExecutionDetail[] = [
    executionFixture({
      id: 7,
      session_id: 3,
      request: 'Delete my obsolete vendor draft.',
      execution_status: 'PENDING_APPROVAL',
      completed_at: null,
      response: null,
      tool_executions: [awaitingTool],
      approvals: [pendingApproval],
    }),
    executionFixture(),
  ];
  const sessionsFixture: SessionOut[] = [
    { id: 4, session_name: 'Onboarding notes', status: 'ACTIVE', created_at: T0, updated_at: T0 },
    { id: 3, session_name: 'Vendor cleanup', status: 'ACTIVE', created_at: T0, updated_at: T0 },
  ];
  const auditDefaults: AuditLogOut[] = [
    auditFixture({
      id: 5,
      execution_id: 7,
      user_id: 2,
      event_type: 'approval_requested',
      outcome: 'INFO',
      resource_type: 'approval',
      resource_id: '42',
      created_at: '2026-12-25T10:00:03Z',
    }),
    auditFixture({
      id: 4,
      event_type: 'tool_executed',
      outcome: 'SUCCESS',
      resource_type: 'tool',
      resource_id: 'search_knowledge',
      created_at: '2026-12-25T10:00:01Z',
    }),
    auditFixture({
      id: 3,
      event_type: 'agent_execution_completed',
      outcome: 'SUCCESS',
      created_at: '2026-12-25T10:00:02Z',
    }),
    auditFixture({
      id: 2,
      execution_id: 7,
      user_id: 2,
      event_type: 'agent_execution_started',
      outcome: 'INFO',
      resource_type: 'execution',
      resource_id: '7',
      created_at: '2026-12-25T10:00:00Z',
    }),
    auditFixture({
      id: 1,
      execution_id: 13,
      user_id: 3,
      event_type: 'policy_denied',
      outcome: 'DENIED',
      resource_type: 'tool',
      resource_id: 'delete_record',
      created_at: '2026-12-24T16:00:00Z',
    }),
  ];

  const state: MockBackendState = {
    authenticated: as !== null,
    user: currentUser,
    csrf: CSRF_TOKEN,
    users,
    tools: options.tools ?? toolsFixture(),
    approvals: options.approvals ?? [pendingApproval],
    executions: options.executions ?? defaultExecutions,
    sessions: options.sessions ?? sessionsFixture,
    auditLogs: options.auditLogs ?? auditDefaults,
    settings: { ...defaultSettings(), ...options.settings },
    chatError: null,
    approvalConflict: null,
    loginError: null,
    chatReply:
      options.chatReply ??
      'The knowledge base explains that sensitive actions require human approval before they execute.',
    calls: [],
  };

  const nextId = (items: Array<{ id: number }>): number =>
    items.reduce((max, item) => Math.max(max, item.id), 0) + 1;

  // Keep approval.execution_id in sync in case tests passed a custom fixture.
  function syncApprovals(executionId: number, approval: ApprovalOut): void {
    const execution = state.executions.find((row) => row.id === executionId);
    if (!execution) return;
    const existing = execution.approvals.findIndex((row) => row.id === approval.id);
    if (existing >= 0) execution.approvals[existing] = approval;
    else execution.approvals.push(approval);
  }

  function findExecution(id: number): ExecutionDetail | undefined {
    return state.executions.find((row) => row.id === id);
  }

  function decide(approval: ApprovalOut, decision: 'approve' | 'reject'): void {
    const timestamp = nowIso();
    approval.reviewed_by = state.user.id;
    approval.reviewed_by_username = state.user.username;
    approval.reviewed_at = timestamp;
    approval.updated_at = timestamp;
    const execution = findExecution(approval.execution_id);
    if (decision === 'reject') {
      approval.status = 'REJECTED';
      if (execution) {
        execution.execution_status = 'REJECTED';
        execution.response = null;
        execution.completed_at = timestamp;
        for (const tool of execution.tool_executions) {
          if (tool.status === 'AWAITING_APPROVAL' && tool.approval_id === approval.id) {
            tool.status = 'DENIED';
            tool.error_code = 'APPROVAL_REJECTED';
            tool.error_message = 'The reviewer rejected this action.';
            tool.completed_at = timestamp;
          }
        }
      }
      return;
    }
    approval.status = 'EXECUTED';
    approval.executed_at = timestamp;
    if (execution) {
      execution.execution_status = 'COMPLETED';
      execution.completed_at = timestamp;
      execution.response = 'Record 9 was deleted after approval.';
      for (const tool of execution.tool_executions) {
        if (tool.status === 'AWAITING_APPROVAL' && tool.approval_id === approval.id) {
          tool.status = 'EXECUTED';
          tool.result = { deleted: true, record_id: 9 };
          tool.completed_at = timestamp;
        }
      }
    }
    syncApprovals(approval.execution_id, approval);
  }

  function isReviewer(): boolean {
    return state.user.role === 'ADMIN' || state.user.role === 'OPERATOR';
  }

  function isAdmin(): boolean {
    return state.user.role === 'ADMIN';
  }

  async function handle(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, '') || '/';
    const csrf = request.headers()['x-csrf-token'] ?? null;
    let body: unknown = null;
    if (method !== 'GET' && method !== 'HEAD') {
      try {
        body = request.postDataJSON();
      } catch {
        body = null;
      }
    }
    state.calls.push({ method, path, search: url.search, csrf, body });

    const unsafe =
      method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE';
    const csrfExempt =
      path === '/auth/login' || path === '/auth/register' || path === '/auth/logout';
    const requiresAuth = path !== '/auth/login' && path !== '/auth/register' && path !== '/health';
    if (requiresAuth && !state.authenticated) {
      await fail(route, 401, 'NOT_AUTHENTICATED', 'Sign in to continue.');
      return;
    }
    if (unsafe && !csrfExempt && csrf !== state.csrf) {
      await fail(
        route,
        403,
        'CSRF_VALIDATION_FAILED',
        'The request could not be verified. Refresh and try again.',
      );
      return;
    }

    const jsonBody = (body ?? {}) as Record<string, unknown>;
    const segments = path
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
    const [resource, idPart, action] = segments;
    const numericId = idPart !== undefined && /^\d+$/.test(idPart) ? Number(idPart) : null;
    const actionNumericId = action !== undefined && /^\d+$/.test(action) ? Number(action) : null;

    // ---- Auth -------------------------------------------------------------
    if (resource === 'auth') {
      if (idPart === 'me' && method === 'GET') {
        await fulfill(route, 200, {
          user: state.user,
          csrf_token: state.csrf,
          auth_method: 'cookie',
        });
        return;
      }
      if (idPart === 'login' && method === 'POST') {
        if (state.loginError) {
          const message = state.loginError;
          state.loginError = null;
          await fail(route, 401, 'INVALID_CREDENTIALS', message);
          return;
        }
        const identifier = String(jsonBody.username ?? '')
          .trim()
          .toLowerCase();
        const password = String(jsonBody.password ?? '');
        const match = state.users.find(
          (user) =>
            user.username.toLowerCase() === identifier || user.email.toLowerCase() === identifier,
        );
        if (!match || password !== PASSWORD) {
          await fail(route, 401, 'INVALID_CREDENTIALS', 'Incorrect username or password.');
          return;
        }
        if (!match.is_active) {
          await fail(route, 401, 'ACCOUNT_INACTIVE', 'This account has been deactivated.');
          return;
        }
        state.user = match;
        state.authenticated = true;
        state.csrf = `csrf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        await fulfill(route, 200, { user: match, csrf_token: state.csrf, expires_in: 1800 });
        return;
      }
      if (idPart === 'logout' && method === 'POST') {
        state.authenticated = false;
        await fulfill(route, 200, { message: 'Signed out.' });
        return;
      }
      if (idPart === 'register' && method === 'POST') {
        const username = String(jsonBody.username ?? '').trim();
        const email = String(jsonBody.email ?? '')
          .trim()
          .toLowerCase();
        if (state.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
          await fail(route, 409, 'USERNAME_TAKEN', 'That username is already registered.');
          return;
        }
        if (state.users.some((user) => user.email.toLowerCase() === email)) {
          await fail(route, 409, 'EMAIL_TAKEN', 'That email address is already registered.');
          return;
        }
        const created: User = {
          id: nextId(state.users),
          username,
          email,
          role: 'VIEWER',
          is_active: true,
          created_at: nowIso(),
          updated_at: nowIso(),
        };
        state.users.push(created);
        await fulfill(route, 201, created);
        return;
      }
      await fail(route, 404, 'NOT_FOUND', 'Resource not found.');
      return;
    }

    if (resource === 'health' && method === 'GET') {
      await fulfill(route, 200, {
        status: 'ok',
        app: 'AEGENTIX',
        version: '0.1.0',
        database: 'ok',
      });
      return;
    }

    if (resource === 'settings' && method === 'GET') {
      await fulfill(route, 200, state.settings);
      return;
    }

    // ---- Dashboard --------------------------------------------------------
    if (resource === 'dashboard' && idPart === 'summary' && method === 'GET') {
      const role = state.user.role;
      const mine = state.executions;
      const count = (status: ExecutionStatus): number =>
        mine.filter((row) => row.execution_status === status).length;
      const reviewer = isReviewer();
      const queue = state.approvals.filter(
        (row) =>
          row.status === 'PENDING' &&
          (reviewer ? row.requested_by !== state.user.id : row.requested_by === state.user.id),
      );
      await fulfill(route, 200, {
        role,
        my_executions_total: mine.length,
        my_executions_completed: count('COMPLETED'),
        my_executions_pending_approval: count('PENDING_APPROVAL'),
        my_executions_blocked_or_failed: count('BLOCKED') + count('FAILED'),
        my_executions_rejected: count('REJECTED'),
        my_executions_expired: count('EXPIRED'),
        my_records_count: 4,
        pending_approvals_for_me: queue.length,
        knowledge_articles_count: 6,
        tools_enabled: state.tools.filter((tool) => tool.is_enabled).length,
        tools_total: state.tools.length,
        recent_executions: mine.slice(0, 5),
        recent_pending_approvals: reviewer ? queue.slice(0, 5) : [],
        can_review_approvals: reviewer,
        can_manage_tools: isAdmin(),
        can_manage_users: isAdmin(),
        can_read_audit: isAdmin(),
      });
      return;
    }

    // ---- Tools ------------------------------------------------------------
    if (resource === 'tools') {
      if (idPart === undefined && method === 'GET') {
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('page_size') ?? '100');
        await fulfill(route, 200, paginate(state.tools, pageNumber, pageSize));
        return;
      }
      if (numericId !== null && action === undefined && method === 'GET') {
        const tool = state.tools.find((row) => row.id === numericId);
        if (!tool) {
          await fail(route, 404, 'TOOL_NOT_FOUND', 'Tool not found.');
          return;
        }
        await fulfill(route, 200, tool);
        return;
      }
      if (numericId !== null && action === undefined && method === 'PATCH') {
        if (!isAdmin()) {
          await fail(route, 403, 'FORBIDDEN', 'Administrator role required.');
          return;
        }
        const tool = state.tools.find((row) => row.id === numericId);
        if (!tool) {
          await fail(route, 404, 'TOOL_NOT_FOUND', 'Tool not found.');
          return;
        }
        if (typeof jsonBody.is_enabled !== 'boolean') {
          await fail(route, 422, 'VALIDATION_ERROR', 'The request could not be validated.');
          return;
        }
        tool.is_enabled = jsonBody.is_enabled;
        tool.updated_at = nowIso();
        await fulfill(route, 200, tool);
        return;
      }
      await fail(route, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      return;
    }

    // ---- Approvals --------------------------------------------------------
    if (resource === 'approvals') {
      if (idPart === 'pending' && method === 'GET') {
        if (!isReviewer()) {
          await fail(route, 403, 'FORBIDDEN', 'Reviewer role required.');
          return;
        }
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('page_size') ?? '50');
        const pending = state.approvals.filter((row) => row.status === 'PENDING');
        await fulfill(route, 200, paginate(pending, pageNumber, pageSize));
        return;
      }
      if (numericId !== null && action === undefined && method === 'GET') {
        if (!isReviewer()) {
          await fail(route, 403, 'FORBIDDEN', 'Reviewer role required.');
          return;
        }
        const approval = state.approvals.find((row) => row.id === numericId);
        if (!approval) {
          await fail(route, 404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
          return;
        }
        await fulfill(route, 200, approval);
        return;
      }
      if (
        numericId !== null &&
        (action === 'approve' || action === 'reject') &&
        method === 'POST'
      ) {
        if (!isReviewer()) {
          await fail(route, 403, 'FORBIDDEN', 'Reviewer role required.');
          return;
        }
        const approval = state.approvals.find((row) => row.id === numericId);
        if (!approval) {
          await fail(route, 404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
          return;
        }
        if (action === 'approve' && state.approvalConflict) {
          const kind = state.approvalConflict;
          state.approvalConflict = null;
          const nextStatus: ApprovalStatus = kind === 'expired' ? 'EXPIRED' : approval.status;
          approval.status = nextStatus;
          const execution = findExecution(approval.execution_id);
          if (kind === 'expired' && execution) {
            execution.execution_status = 'EXPIRED';
            execution.completed_at = nowIso();
          }
          await fail(
            route,
            409,
            kind === 'expired' ? 'APPROVAL_EXPIRED' : 'APPROVAL_ALREADY_DECIDED',
            kind === 'expired'
              ? 'This approval request has expired.'
              : 'This approval request has already been decided.',
          );
          return;
        }
        if (approval.status !== 'PENDING') {
          await fail(
            route,
            409,
            'APPROVAL_ALREADY_DECIDED',
            'This approval request has already been decided.',
          );
          return;
        }
        if (approval.requested_by === state.user.id) {
          await fail(
            route,
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'You cannot decide your own approval request.',
          );
          return;
        }
        if (action === 'approve') {
          decide(approval, 'approve');
        } else {
          decide(approval, 'reject');
        }
        const execution = findExecution(approval.execution_id);
        await fulfill(route, 200, {
          approval,
          execution_id: approval.execution_id,
          execution_status: execution?.execution_status ?? 'REJECTED',
          response: execution?.response ?? null,
        });
        return;
      }
      await fail(route, 404, 'NOT_FOUND', 'Resource not found.');
      return;
    }

    // ---- Users ------------------------------------------------------------
    if (resource === 'users') {
      if (!isAdmin()) {
        await fail(route, 403, 'FORBIDDEN', 'Administrator role required.');
        return;
      }
      if (idPart === undefined && method === 'GET') {
        const query = (url.searchParams.get('query') ?? '').trim().toLowerCase();
        const role = url.searchParams.get('role') ?? '';
        const active = url.searchParams.get('is_active') ?? '';
        let rows = [...state.users];
        if (query)
          rows = rows.filter(
            (u) =>
              u.username.toLowerCase().includes(query) || u.email.toLowerCase().includes(query),
          );
        if (role) rows = rows.filter((u) => u.role === role);
        if (active === 'true') rows = rows.filter((u) => u.is_active);
        if (active === 'false') rows = rows.filter((u) => !u.is_active);
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('page_size') ?? '20');
        await fulfill(route, 200, paginate(rows, pageNumber, pageSize));
        return;
      }
      if (numericId !== null && action === undefined && method === 'PATCH') {
        const target = state.users.find((u) => u.id === numericId);
        if (!target) {
          await fail(route, 404, 'USER_NOT_FOUND', 'User not found.');
          return;
        }
        if (target.id === state.user.id) {
          await fail(
            route,
            409,
            'SELF_MODIFICATION_NOT_ALLOWED',
            'You cannot change your own role or deactivate your own account.',
          );
          return;
        }
        if (
          typeof jsonBody.role === 'string' &&
          ['ADMIN', 'OPERATOR', 'VIEWER'].includes(jsonBody.role)
        ) {
          target.role = jsonBody.role as Role;
        }
        if (typeof jsonBody.is_active === 'boolean') {
          target.is_active = jsonBody.is_active;
        }
        target.updated_at = nowIso();
        await fulfill(route, 200, target);
        return;
      }
      await fail(route, 404, 'NOT_FOUND', 'Resource not found.');
      return;
    }

    // ---- Audit ------------------------------------------------------------
    if (resource === 'audit-logs' && method === 'GET') {
      if (!isAdmin()) {
        await fail(route, 403, 'FORBIDDEN', 'Administrator role required.');
        return;
      }
      let rows = [...state.auditLogs].sort((a, b) => b.id - a.id);
      if (numericId !== null) {
        rows = rows.filter((row) => row.execution_id === numericId);
      } else if (idPart === undefined) {
        const executionId = url.searchParams.get('execution_id');
        const userId = url.searchParams.get('user_id');
        const eventType = url.searchParams.get('event_type');
        const outcome = url.searchParams.get('outcome');
        if (executionId) rows = rows.filter((row) => row.execution_id === Number(executionId));
        if (userId) rows = rows.filter((row) => row.user_id === Number(userId));
        if (eventType) rows = rows.filter((row) => row.event_type === eventType);
        if (outcome) rows = rows.filter((row) => row.outcome === outcome);
      }
      const pageNumber = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('page_size') ?? '25');
      await fulfill(route, 200, paginate(rows, pageNumber, pageSize));
      return;
    }

    // ---- Agent ------------------------------------------------------------
    if (resource === 'agent') {
      if (idPart === 'chat' && method === 'POST') {
        const message = String(jsonBody.message ?? '').trim();
        if (!message) {
          await fail(route, 422, 'VALIDATION_ERROR', 'Write a request for the agent.');
          return;
        }
        if (state.chatError) {
          const { status, code, message: errorMessage } = state.chatError;
          state.chatError = null;
          await fail(route, status, code, errorMessage);
          return;
        }
        const requestedSession =
          typeof jsonBody.session_id === 'number' ? jsonBody.session_id : null;
        let session =
          requestedSession === null
            ? undefined
            : state.sessions.find((row) => row.id === requestedSession);
        if (!session) {
          session = {
            id: nextId(state.sessions),
            session_name: message.length > 48 ? `${message.slice(0, 47)}…` : message,
            status: 'ACTIVE',
            created_at: nowIso(),
            updated_at: nowIso(),
          };
          state.sessions.push(session);
        }
        const executionId = nextId(state.executions);
        const timestamp = nowIso();
        const wantsDelete = /\bdelete\b/i.test(message);

        if (wantsDelete) {
          const approval: ApprovalOut = approvalFixture({
            id: nextId(state.approvals),
            execution_id: executionId,
            requested_by: state.user.id,
            requested_by_username: state.user.username,
            action_type: 'delete_record',
            action_payload: { tool_name: 'delete_record', arguments: { record_id: 9 } },
            reason: message,
            target_resource: 'record:9',
            status: 'PENDING',
            created_at: timestamp,
            updated_at: timestamp,
          });
          const execution: ExecutionDetail = executionFixture({
            id: executionId,
            session_id: session.id,
            request: message,
            execution_status: 'PENDING_APPROVAL',
            error_code: null,
            started_at: timestamp,
            completed_at: null,
            response: null,
            tool_executions: [
              toolRow({
                id: nextId(state.executions.flatMap((row) => row.tool_executions)),
                execution_id: executionId,
                approval_id: approval.id,
                tool_name: 'delete_record',
                arguments: { record_id: 9 },
                result: null,
                status: 'AWAITING_APPROVAL',
                risk_level: 'HIGH',
                requires_approval: true,
                started_at: timestamp,
                completed_at: null,
              }),
            ],
            approvals: [approval],
          });
          state.approvals.push(approval);
          state.executions.push(execution);
          const response: ChatResponse = {
            execution_id: executionId,
            session_id: session.id,
            status: 'PENDING_APPROVAL',
            response: null,
            error_code: null,
            approval,
          };
          await fulfill(route, 200, response);
          return;
        }

        const execution: ExecutionDetail = executionFixture({
          id: executionId,
          session_id: session.id,
          request: message,
          execution_status: 'COMPLETED',
          error_code: null,
          started_at: timestamp,
          completed_at: timestamp,
          response: state.chatReply,
          tool_executions: [
            toolRow({
              id: nextId(state.executions.flatMap((row) => row.tool_executions)),
              execution_id: executionId,
              tool_name: 'search_knowledge',
              arguments: { query: message.slice(0, 80) },
              result: { matches: 1 },
              status: 'EXECUTED',
              started_at: timestamp,
              completed_at: timestamp,
            }),
          ],
          approvals: [],
        });
        state.executions.push(execution);
        const response: ChatResponse = {
          execution_id: executionId,
          session_id: session.id,
          status: 'COMPLETED',
          response: state.chatReply,
          error_code: null,
          approval: null,
        };
        await fulfill(route, 200, response);
        return;
      }

      if (idPart === 'sessions' && action === undefined && method === 'GET') {
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('page_size') ?? '50');
        await fulfill(route, 200, paginate(state.sessions, pageNumber, pageSize));
        return;
      }
      if (idPart === 'sessions' && actionNumericId !== null && method === 'GET') {
        const session = state.sessions.find((row) => row.id === actionNumericId);
        if (!session) {
          await fail(route, 404, 'SESSION_NOT_FOUND', 'Session not found.');
          return;
        }
        await fulfill(route, 200, session);
        return;
      }

      if (idPart === 'executions' && action === undefined && method === 'GET') {
        let rows = [...state.executions].sort((a, b) => b.id - a.id);
        const status = url.searchParams.get('status');
        const sessionId = url.searchParams.get('session_id');
        if (status) rows = rows.filter((row) => row.execution_status === status);
        if (sessionId) rows = rows.filter((row) => row.session_id === Number(sessionId));
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('page_size') ?? '20');
        const summaries = rows.map(
          ({ response: _response, tool_executions: _tools, approvals: _approvals, ...summary }) =>
            summary,
        );
        await fulfill(route, 200, paginate(summaries, pageNumber, pageSize));
        return;
      }
      if (idPart === 'executions' && actionNumericId !== null && method === 'GET') {
        const execution = findExecution(actionNumericId);
        if (!execution) {
          await fail(route, 404, 'EXECUTION_NOT_FOUND', 'Execution not found.');
          return;
        }
        await fulfill(route, 200, execution);
        return;
      }
      await fail(route, 404, 'NOT_FOUND', 'Resource not found.');
      return;
    }

    await fail(route, 404, 'NOT_FOUND', 'Resource not found.');
  }

  await page.route('**/api/v1/**', handle);
  return { state };
}

/** Fill the sign-in form and wait for the dashboard to load. */
export async function uiLogin(
  page: Page,
  username: string,
  password: string = PASSWORD,
): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
}
