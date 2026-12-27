# AEGENTIX API Reference

Base URL (local development): `http://localhost:5173/api/v1` through the Vite dev server, or
`http://127.0.0.1:8000/api/v1` directly. In Docker Compose the frontend nginx proxies
`/api/` to the backend, so clients only need `http://localhost:5173/api/v1`.

Interactive OpenAPI docs are served at `/docs` and `/openapi.json` when
`ENVIRONMENT=production` is **not** set; they are disabled in production.

## 1. Conventions

### Authentication

Two mechanisms are accepted on every protected endpoint:

| Mode | How | CSRF requirement for unsafe methods |
|---|---|---|
| Browser cookie session | `POST /auth/login` sets `aegentix_access_token` (HttpOnly) and `aegentix_csrf_token` cookies | `Origin` header matching `CORS_ORIGINS` **and** `X-CSRF-Token` header equal to the CSRF cookie |
| Bearer token (API clients, tests) | `Authorization: Bearer <jwt>` | none (no cookie is used) |

The login response body and `GET /auth/me` (cookie mode) include `csrf_token` so a SPA can keep
it in memory. The CSRF check applies to all `POST/PUT/PATCH/DELETE` requests under `/api/v1`
that carry the access cookie and no `Authorization: Bearer` header, except `/auth/login` and
`/auth/register`. Failures return `403 CSRF_VALIDATION_FAILED`.

### Error envelope

All errors, including 404/405/413/422/429/500, use:

```json
{
  "error": {
    "code": "APPROVAL_EXPIRED",
    "message": "This approval request has expired and can no longer be approved or rejected.",
    "details": null
  }
}
```

`details` is omitted unless present. Validation errors (`422`) include a list of
`{loc, msg, type}` entries and never echo submitted values. `429` responses include a
`Retry-After` header. Stack traces and internal exception text are never returned.

### Pagination

List endpoints return a standard page:

```json
{ "items": [], "total": 0, "page": 1, "page_size": 20, "pages": 0 }
```

Query parameters: `page` ≥ 1 (default 1), `page_size` 1–100 (default 20, audit-by-execution
default 100). Unknown query parameters are ignored; unknown JSON body fields are rejected with
`422 VALIDATION_ERROR`.

### Timestamps

All timestamps are ISO-8601 UTC.

### Roles

`VIEWER`, `OPERATOR`, `ADMIN`. Public registration always creates an active `VIEWER`. The
backend enforces every permission; the UI only hides actions for usability.

## 2. Health and root

### `GET /api/v1/health` — public

`200` when the database answers `SELECT 1`, `503` otherwise:

```json
{ "status": "ok", "app": "AEGENTIX", "version": "0.1.0", "database": "ok" }
```

`GET /` is a small public liveness payload (not versioned). `GET /api/v1/settings` requires
authentication.

## 3. Authentication — `/api/v1/auth`

### `POST /auth/register` — public (rate limit: auth)

Body: `{ "username": "alice", "email": "alice@example.com", "password": "..." }`

* `username`: 3–50 chars, lowercased, `[a-z0-9_.-]` only.
* `email`: valid email, lowercased.
* `password`: 12–128 chars, ≤256 UTF-8 bytes, no leading/trailing whitespace.

`201` → `UserOut`. The account is always created as active `VIEWER`; no session is created. A
duplicate username/email returns `409 ACCOUNT_EXISTS`.

### `POST /auth/login` — public (rate limit: auth)

Body: `{ "username": "alice", "password": "..." }` — `username` may be a username **or** email.

`200` → sets auth cookies and returns:

```json
{
  "user": { "id": 2, "username": "alice", "email": "alice@example.com",
            "role": "VIEWER", "is_active": true, "created_at": "...", "updated_at": "..." },
  "csrf_token": "<random>",
  "expires_in": 1800
}
```

Errors: `401 INVALID_CREDENTIALS` (generic for unknown user, wrong password or inactive
account), `429 RATE_LIMITED`.

### `GET /auth/me` — authenticated

Returns `{ "user": UserOut, "csrf_token": string|null, "auth_method": "cookie"|"bearer" }`.
For cookie sessions the CSRF token is the existing cookie value (re-issued if missing); for
bearer sessions it is `null`. `401` when unauthenticated, token invalid/expired, or account
disabled (`ACCOUNT_DISABLED`).

### `POST /auth/logout` — optional auth, CSRF-protected for cookie sessions

Audits `user_logout` when authenticated, clears both cookies, returns `{ "message": "Signed out." }`.

## 4. Agent — `/api/v1/agent` (all authenticated, own data only)

### `POST /agent/chat` (rate limit: agent chat, per user)

Body: `{ "message": "string", "session_id": 1 }` (`session_id` optional; omit to create a new
session). `message` is 1–20000 chars in the schema; the input guardrail enforces
`CHAT_REQUEST_MAX_CHARS` (default 4000) and prompt-injection screening.

`200` → `ChatResponse`:

```json
{
  "execution_id": 12,
  "session_id": 4,
  "status": "COMPLETED",
  "response": "Here is the answer ...",
  "error_code": null,
  "approval": null
}
```

`status` is one of:

| Status | Meaning |
|---|---|
| `COMPLETED` | The agent answered (optionally after running read/create/update tools, or after explaining a recoverable tool failure). |
| `BLOCKED` | Input guardrail, policy engine or argument validation blocked the request; nothing sensitive executed. `error_code` explains why. |
| `PENDING_APPROVAL` | The agent proposed a sensitive action; the workflow is paused and `approval` contains the `ApprovalOut` dossier. No tool has executed. Allowed initial tool actions (if any) are visible in execution detail. |
| `REJECTED` | A reviewer rejected the pending action; it never executed. |
| `EXPIRED` | The approval request expired before execution. |
| `FAILED` | Model unavailable, invalid model output, execution-time revalidation failure, an unrecovered or repeated tool failure, or internal error. |

**Bounded recovery.** The tool catalog sent to the model (`INPUT_JSON.tools[].arguments`)
includes each argument's JSON type, required/optional status, bounds and default. If the policy
engine rejects a proposal with `INVALID_TOOL_ARGUMENTS` (before the executor is reached), the
graph gives the model one recovery turn containing only field-level validation errors and error
codes so it can retry or explain; `recovery_attempts` allows at most one recovery turn per
execution. A non-approval tool failure with `RECORD_NOT_FOUND` or `VALIDATION_ERROR` (rolled back
via savepoint) also gets that one recovery turn so the agent can give a final answer. Every
retried proposal passes the full policy check again and is audited; repeating an invalid or
failing call, or exhausting the iteration cap, ends the execution `BLOCKED` or `FAILED` with the
underlying `error_code`. Approval-bound execution never takes the recovery path.

When `status` is `PENDING_APPROVAL`, `approval` is an `ApprovalOut` (section 6). The requester
cannot approve their own request (`403 SELF_APPROVAL_FORBIDDEN`); active `ADMIN`/`OPERATOR`
users other than the requester can review it via `/approvals`.

Notable `error_code` values: `INVALID_REQUEST`, `EMPTY_REQUEST`, `REQUEST_TOO_LONG`,
`PROMPT_INJECTION_DETECTED`, `INVALID_TOOL_CALL`, `UNKNOWN_TOOL`, `TOOL_NOT_REGISTERED`,
`TOOL_POLICY_MISMATCH`, `TOOL_DISABLED`, `PERMISSION_DENIED`, `ACTION_RISK_BLOCKED`,
`INVALID_TOOL_ARGUMENTS`, `ITERATION_LIMIT`, `LLM_UNAVAILABLE`, `LLM_INVALID_OUTPUT`,
`INVALID_AGENT_OUTPUT`, `AGENT_OUTPUT_TOO_LONG`, `AGENT_EXECUTION_ERROR`, `USER_INACTIVE`,
`APPROVAL_REQUIRED`, `APPROVAL_PAUSE_FAILED`.

Request-level errors: `401` unauthenticated, `404` when `session_id` does not exist or is not
owned by the caller, `422` schema validation, `429 RATE_LIMITED`.

### `GET /agent/executions`

Query: `page`, `page_size`, `status` (execution status filter), `session_id`. Returns
`Page[ExecutionSummary]`, newest first, scoped to the caller:

```json
{ "id": 12, "session_id": 4, "request": "...", "execution_status": "COMPLETED",
  "error_code": null, "started_at": "...", "completed_at": "..." }
```

### `GET /agent/executions/{execution_id}`

Returns `ExecutionDetail` for an execution owned by the caller (`404 EXECUTION_NOT_FOUND`
otherwise — including for admins):

```json
{
  "id": 12, "session_id": 4, "request": "...", "execution_status": "COMPLETED",
  "error_code": null, "started_at": "...", "completed_at": "...",
  "response": "...",
  "tool_executions": [
    {
      "id": 3, "execution_id": 12, "approval_id": null, "tool_name": "search_knowledge",
      "arguments": {"query": "approval"}, "result": {"articles": [], "count": 0},
      "status": "EXECUTED", "risk_level": "LOW", "requires_approval": false,
      "error_code": null, "error_message": null, "started_at": "...", "completed_at": "..."
    }
  ],
  "approvals": [ /* ApprovalOut[] */ ]
}
```

`tool_executions[].status` ∈ `AWAITING_APPROVAL`, `EXECUTING`, `EXECUTED`, `FAILED`, `DENIED`,
`EXPIRED`. Tool-level failures (`FAILED`/`DENIED`) carry `error_code` such as
`RECORD_NOT_FOUND`, `VALIDATION_ERROR`, `PERMISSION_DENIED`, `USER_INACTIVE`,
`REVIEWER_NOT_AUTHORIZED`, or `TOOL_EXECUTION_FAILED`.

### `GET /agent/sessions` and `GET /agent/sessions/{session_id}`

`Page[SessionOut]` (owned sessions, newest updated first) and a single `SessionOut`
(`404` if not owned):

```json
{ "id": 4, "session_name": "...", "status": "ACTIVE", "created_at": "...", "updated_at": "..." }
```

## 5. Tools — `/api/v1/tools` (authenticated; PATCH is ADMIN only)

`ToolOut`:

```json
{
  "id": 1, "tool_name": "search_records", "description": "...",
  "required_permission": "records:read", "risk_level": "LOW",
  "category": "READ", "requires_approval": false, "is_enabled": true,
  "created_at": "...", "updated_at": "..."
}
```

| Method & path | Access | Description |
|---|---|---|
| `GET /tools?page=&page_size=` | Any authenticated user | `Page[ToolOut]` in stable spec order |
| `GET /tools/{tool_id}` | Any authenticated user | `ToolOut`, `404 NOT_FOUND` if missing |
| `PATCH /tools/{tool_id}` | ADMIN (`tools:manage`) | Body `{ "is_enabled": true }` (strict boolean, no other fields). Returns `ToolOut`. Audits `tool_enabled` / `tool_disabled` only when the value changes. |

Registered tools (6): `search_records`, `get_record_details`, `search_knowledge` (READ, LOW),
`create_record` (CREATE, MEDIUM), `update_record` (UPDATE, MEDIUM), `delete_record` (DELETE,
HIGH, `requires_approval: true`, **disabled by default**). Metadata is immutable through the
API. Seed order matches the table above.

## 6. Approvals — `/api/v1/approvals` (reviewers: active ADMIN/OPERATOR)

`ApprovalOut`:

```json
{
  "id": 7, "execution_id": 12, "requested_by": 2, "requested_by_username": "alice",
  "action_type": "delete_record",
  "action_payload": { "tool_name": "delete_record", "arguments": { "record_id": 5 } },
  "payload_hash": "<sha256 hex of canonical json>",
  "risk_level": "HIGH", "reason": "User asked to remove obsolete note",
  "target_resource": "record:5", "status": "PENDING",
  "reviewed_by": null, "reviewed_by_username": null, "reviewed_at": null,
  "expires_at": "...", "executed_at": null, "created_at": "...", "updated_at": "..."
}
```

`status` ∈ `PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`, `EXECUTED`, `FAILED`.

| Method & path | Access | Description |
|---|---|---|
| `GET /approvals/pending?page=&page_size=` | Active ADMIN/OPERATOR | `Page[ApprovalOut]`, `PENDING`, not expired, **excludes the caller's own requests**, soonest expiry first. `403 REVIEWER_REQUIRED` for viewers. |
| `GET /approvals/{approval_id}` | Requester or an active reviewer | `ApprovalOut`. `404 NOT_FOUND` when missing; `403 FORBIDDEN` for unrelated viewers. |
| `POST /approvals/{approval_id}/approve` | Active ADMIN/OPERATOR, not the requester (rate limit: approvals) | No body (any body is ignored). Executes the bound action exactly once if all revalidation passes and returns `ApprovalDecisionResponse`. |
| `POST /approvals/{approval_id}/reject` | Same as approve (rate limit: approvals) | No body. Marks the request `REJECTED` and the execution `REJECTED`; the action never executes. Returns `ApprovalDecisionResponse`. |

`ApprovalDecisionResponse`:

```json
{
  "approval": { /* ApprovalOut */ },
  "execution_id": 12,
  "execution_status": "COMPLETED",
  "response": "The record was deleted as approved."
}
```

If an organization-level revalidation fails during approval execution (for example the
requester or reviewer was deactivated or demoted), approval still returns `200` with
`approval.status = "FAILED"` and `execution_status = "FAILED"`; the action was **not** executed
and `approval_execution_failed` is audited. For a rejected action `execution_status` is
`REJECTED`.

Decision error codes (all `409`, no state change beyond expiry where applicable):

| Code | Meaning |
|---|---|
| `APPROVAL_EXPIRED` | TTL elapsed. The approval is transitioned to `EXPIRED` and triggers an execution `EXPIRED`. |
| `APPROVAL_ALREADY_APPROVED` | Already approved; approve/reject again is a conflict. |
| `APPROVAL_ALREADY_EXECUTED` | Already executed; cannot be approved/rejected again. |
| `APPROVAL_ALREADY_REJECTED` | Already rejected; terminal. |
| `APPROVAL_PAYLOAD_MISMATCH` | Stored payload no longer matches its SHA-256 hash (tampering). The request is transitioned to `REJECTED`, execution to `FAILED`, and audited. |
| `APPROVAL_NOT_PENDING` | Any other non-pending status. |

Other errors: `403 SELF_APPROVAL_FORBIDDEN` (also audited as `permission_denied`),
`403 REVIEWER_REQUIRED`, `404 NOT_FOUND`, `429 RATE_LIMITED`.

### Tool argument schemas (validated by the policy engine before any approval/execution)

All schemas reject unknown fields and do not coerce types (`strict=True`); strings are
stripped.

| Tool | Arguments |
|---|---|
| `search_records` | `query?: string (≤200)`, `category?: string (≤100)`, `limit?: int 1–20 (default 10)` — only the caller's non-deleted records |
| `get_record_details` | `record_id: int > 0` — caller-owned, non-deleted, else `RECORD_NOT_FOUND` |
| `search_knowledge` | `query: string 1–200`, `category?: string (≤100)`, `limit?: int 1–10 (default 5)` |
| `create_record` | `title: string 1–500`, `content?: string (≤200000)`, `category?: string 1–200 (default "general")` — owner is always the caller |
| `update_record` | `record_id: int > 0`, and at least one of `title?: 1–500`, `content?: ≤200000`, `category?: 1–200` (no-op updates are blocked) |
| `delete_record` | `record_id: int > 0` — soft delete; **requires approval**; tool disabled by default |

Runtime bounds (`RECORD_TITLE_MAX`, `RECORD_CONTENT_MAX`, `RECORD_CATEGORY_MAX`) are enforced
when the record tool executes in addition to the schema's static maxima. The model's tool catalog
(`INPUT_JSON.tools[].arguments`) is generated from these same schemas and shows each argument's
JSON type, required/optional status, bounds and default (for example
`limit: "integer, optional, 1-20, default 10"`).

## 7. Users — `/api/v1/users` (ADMIN only, `users:manage`)

`UserOut` has the same fields as in the login response; password hashes are never serialized.

| Method & path | Description |
|---|---|
| `GET /users?page=&page_size=&query=&role=&is_active=` | `Page[UserOut]`. `query` matches username/email case-insensitively with LIKE wildcards escaped as literals; `role` ∈ `VIEWER|OPERATOR|ADMIN`; `is_active` boolean |
| `PATCH /users/{user_id}` | Body `{ "role"?: Role, "is_active"?: boolean }` with at least one field and no others (`422` otherwise). Returns `UserOut`. |

Rules:

* Changing role or deactivating takes effect immediately on the user's next request (every
  request reloads the user row); deactivation does not delete data.
* `409 SELF_MODIFICATION_FORBIDDEN` when an admin tries to change their own `role` or
  deactivate themselves.
* `409 LAST_ADMIN_PROTECTED` when the change would leave no active ADMIN.
* `404 NOT_FOUND` for an unknown user. Every role/status change is audited
  (`user_role_changed`, `user_status_changed`); no-op patches do not add duplicate audit rows.
* Only `is_active`/`role` are writable; usernames, emails and password hashes cannot be
  changed through this endpoint.

## 8. Audit logs — `/api/v1/audit-logs` (ADMIN only, `audit:read`)

`AuditLogOut`:

```json
{
  "id": 41, "execution_id": 12, "user_id": 2, "event_type": "approval_approved",
  "outcome": "SUCCESS", "resource_type": "approval", "resource_id": "7",
  "event_details": { "approval_id": 7 }, "created_at": "..."
}
```

| Method & path | Description |
|---|---|
| `GET /audit-logs?page=&page_size=&execution_id=&event_type=&user_id=&outcome=` | `Page[AuditLogOut]`, **newest first** (by `created_at` then `id` descending). Filters are exact matches (event type and outcome are exact strings; `outcome` ∈ `SUCCESS`, `FAILURE`, `DENIED`, `INFO`). |
| `GET /audit-logs/{execution_id}` | `Page[AuditLogOut]` for one execution, newest first; default `page_size=100`. |

The log is append-only (database triggers reject UPDATE/DELETE/TRUNCATE) and details are
redacted before storage. Non-admin callers receive `403 FORBIDDEN`.

## 9. Dashboard — `/api/v1/dashboard/summary` (authenticated)

Returns counts scoped to the caller and capability flags from the caller's **current** role:

```json
{
  "role": "OPERATOR",
  "my_executions_total": 5, "my_executions_completed": 3,
  "my_executions_pending_approval": 1, "my_executions_blocked_or_failed": 0,
  "my_executions_rejected": 0, "my_executions_expired": 1,
  "my_records_count": 4,
  "pending_approvals_for_me": 2,
  "knowledge_articles_count": 6, "tools_enabled": 5, "tools_total": 6,
  "recent_executions": [ /* ExecutionSummary[] */ ],
  "recent_pending_approvals": [ /* ApprovalOut[]; empty for viewers, excludes own requests */ ],
  "can_review_approvals": true, "can_manage_tools": false,
  "can_manage_users": false, "can_read_audit": false
}
```

`my_records_count` counts the caller's non-deleted records. `pending_approvals_for_me` is the
count of pending requests the caller may review (others' requests; 0 for viewers).
`tools_enabled` / `tools_total` are registry-wide.

## 10. Settings — `/api/v1/settings` (authenticated)

Read-only, non-secret runtime settings:

```json
{
  "app_name": "AEGENTIX", "app_version": "0.1.0", "environment": "development",
  "approval_ttl_minutes": 30, "access_token_expire_minutes": 30,
  "agent_max_iterations": 6, "tool_timeout_seconds": 10,
  "llm_provider": "ollama", "llm_model": "qwen3:4b", "llm_timeout_seconds": 300.0,
  "chat_request_max_chars": 4000, "record_title_max": 200, "record_content_max": 20000,
  "record_category_max": 100,
  "rate_limit_enabled": true, "rate_limit_window_seconds": 60,
  "rate_limit_auth_per_minute": 20, "rate_limit_agent_per_minute": 30,
  "rate_limit_approvals_per_minute": 30, "rate_limit_default_per_minute": 120,
  "cookie_secure": false, "checkpoint_backend": "postgres"
}
```

With `LLM_PROVIDER=gemini`, the same fields report `"llm_provider": "gemini"` and the configured
`GEMINI_MODEL` (default `gemini-3.5-flash-lite`). No connection strings, keys, tokens or secrets
are ever returned.

## 11. Quick example flow (cookie + CSRF)

```bash
BASE=http://127.0.0.1:8000/api/v1
ORIGIN=http://localhost:5173
JAR=$(mktemp)

# 1. Login (sets HttpOnly access cookie + readable CSRF cookie)
LOGIN=$(curl -s -c "$JAR" -H 'Content-Type: application/json' \
  -d '{"username":"alice","password":"Correct-Horse-9-Battery"}' \
  "$BASE/auth/login")
CSRF=$(printf '%s' "$LOGIN" | python -c 'import sys,json; print(json.load(sys.stdin)["csrf_token"])')

# 2. Chat
curl -s -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $ORIGIN" \
  -H "X-CSRF-Token: $CSRF" \
  -d '{"message":"Search my records for notes about approval"}' "$BASE/agent/chat"

# 3. Review a pending approval as a different reviewer
curl -s -b "$REVIEWER_JAR" -X POST -H "Origin: $ORIGIN" \
  -H "X-CSRF-Token: $REVIEWER_CSRF" "$BASE/approvals/7/approve"
```

Bearer mode for scripts/tests is equivalent: obtain the token from `create_access_token` or a
token endpoint you own, then send `Authorization: Bearer <jwt>`; CSRF headers and cookies are
not needed.

## 12. Complete error-code index

| HTTP | Codes |
|---|---|
| 400 | `BAD_REQUEST`, `INVALID_REQUEST`, `EMPTY_REQUEST` |
| 401 | `AUTHENTICATION_REQUIRED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `ACCOUNT_DISABLED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `CSRF_VALIDATION_FAILED`, `REVIEWER_REQUIRED`, `SELF_APPROVAL_FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 405 | `METHOD_NOT_ALLOWED` |
| 409 | `ACCOUNT_EXISTS`, `SELF_MODIFICATION_FORBIDDEN`, `LAST_ADMIN_PROTECTED`, `APPROVAL_EXPIRED`, `APPROVAL_ALREADY_APPROVED`, `APPROVAL_ALREADY_EXECUTED`, `APPROVAL_ALREADY_REJECTED`, `APPROVAL_PAYLOAD_MISMATCH`, `APPROVAL_NOT_PENDING`, `APPROVAL_PAUSE_FAILED` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `VALIDATION_ERROR` |
| 429 | `RATE_LIMITED` (with `Retry-After`) |
| 500 | `INTERNAL_ERROR` |
| 503 | health payload `{status: "degraded"}` (health endpoint only) |

Agent runs (`ChatResponse.error_code`) and approval execution failures can also report: `UNKNOWN_TOOL`, `TOOL_NOT_REGISTERED`, `TOOL_POLICY_MISMATCH`, `TOOL_DISABLED`, `PERMISSION_DENIED`, `ACTION_RISK_BLOCKED`, `INVALID_TOOL_CALL`, `INVALID_TOOL_ARGUMENTS`, `ITERATION_LIMIT`, `LLM_UNAVAILABLE`, `LLM_INVALID_OUTPUT`, `INVALID_AGENT_OUTPUT`, `AGENT_OUTPUT_TOO_LONG`, `AGENT_EXECUTION_ERROR`, `USER_INACTIVE`, `APPROVAL_REQUIRED`, `APPROVAL_REJECTED`, `APPROVAL_EXPIRED`, `RECORD_NOT_FOUND`, `VALIDATION_ERROR` (tool-level), `EXECUTION_NOT_RUNNING`, `EXECUTION_NOT_FOUND`, `APPROVAL_NOT_FOUND`, `APPROVAL_NOT_APPROVED`, `REVIEWER_NOT_AUTHORIZED`, `TOOL_EXECUTION_FAILED`, `TOOL_EXECUTION_ERROR`, `APPROVAL_EXECUTION_INVALID`, `APPROVAL_EXECUTION_MISMATCH`, `WORKFLOW_STATE_INVALID`, `WORKFLOW_RESUME_FAILED`, `POLICY_STATE_INVALID`, `APPROVAL_REQUEST_INVALID`, `APPROVAL_PERSISTENCE_FAILED`, `UNEXPECTED_INTERRUPT`.
