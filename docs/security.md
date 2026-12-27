# AEGENTIX Security Model

> **The AI can recommend an action, but the application must authorize its execution.**

This document describes the threats AEGENTIX addresses, the controls that enforce
them, how to verify the controls with the automated suite, and the deliberate
limitations of the MVP.

## 1. Security objectives

| Objective | Primary controls |
|---|---|
| Only authenticated, active users can act | JWT access tokens (HttpOnly cookie or Bearer), DB re-read of `is_active` and `role` on every request |
| Users can only touch their own data | `owner_id` / `user_id` scoping in every query and tool; no role bypasses ownership |
| The LLM cannot authorize itself | Deterministic policy engine, strict argument schemas, independent execution-time re-check |
| Sensitive actions need a human | Persistent LangGraph interrupt, approval bound to an exact payload + SHA-256 hash, reviewer ≠ requester |
| Approved actions execute at most once | Row locks, unique idempotency keys, revalidation at resumption and at execution |
| Attacks and misuse are visible | Append-only `audit_logs` (DB triggers), redacted details, stable event names |
| No secrets leak to clients or logs | Argon2id hashes, redacted audit/output text, generic validation errors, no stack traces |

## 2. Authentication and sessions

* **Passwords** are hashed with Argon2id (`pwdlib.PasswordHash.recommended()`). Registration
  requires 12–128 characters, no leading/trailing whitespace and ≤256 UTF-8 bytes; public
  registration **always** creates an active `VIEWER` (`role` is not accepted in the body).
* **Access tokens** are HS256 JWTs signed with `JWT_SECRET_KEY` (minimum 32 characters),
  carrying `sub`, `iat`, `exp`, `jti` and `type: access`. Lifetime is
  `ACCESS_TOKEN_EXPIRE_MINUTES` (default 30, max 240).
* **Two delivery modes** are accepted:
  * **Browser (cookie):** `aegentix_access_token` is `HttpOnly`, `SameSite=Strict` (configurable),
    `Secure` when `COOKIE_SECURE=true` or `ENVIRONMENT=production`; path `/`.
    A companion non-HttpOnly `aegentix_csrf_token` cookie holds the CSRF token.
  * **API client (Bearer):** `Authorization: Bearer <jwt>` is accepted for scripts and tests.
    Bearer requests do not take part in the cookie double-submit check (they are not
    ambient browser credentials).
* **Every authenticated request** decodes the token, loads the user from the database and
  rejects missing users or `is_active = false` (`ACCOUNT_DISABLED`). Demotions, role changes
  and deactivation therefore take effect on the very next request; there is no token
  revocation list (see limitations).
* **Login failures** return a single generic `INVALID_CREDENTIALS` message for unknown users,
  wrong passwords and inactive accounts, and are audited as `user_login_failed`.
* **Logout** clears both cookies; it requires CSRF when called with a cookie session.
* **Admin provisioning:** no public admin signup. Create the first administrator with
  `python -m app.cli create-admin` (interactive prompt or `--password-stdin`; `--password`
  exists for automation but is discouraged because it appears in shell history).

## 3. Authorization (RBAC) and ownership

Permissions are defined in `app/core/permissions.py` and enforced by backend dependencies
(`require_permission`) and by the policy engine — never by the frontend.

| Permission | VIEWER | OPERATOR | ADMIN |
|---|:---:|:---:|:---:|
| `records:read` (own records) | ✓ | ✓ | ✓ |
| `knowledge:read` | ✓ | ✓ | ✓ |
| `records:create` (own records) | – | ✓ | ✓ |
| `records:update` (own records) | – | ✓ | ✓ |
| `records:delete` (own records, approval-gated) | – | ✓ | ✓ |
| `approvals:review` (others' requests) | – | ✓ | ✓ |
| `tools:manage` | – | – | ✓ |
| `users:manage` | – | – | ✓ |
| `audit:read` | – | – | ✓ |

* `ADMIN` does **not** bypass ownership: it cannot read, search, update or delete another
  user's `records`, `agent_sessions`, `agent_executions`, `tool_executions`, audit-of-others via
  agent APIs, or chat in another user's session. Admin-only endpoints manage users, tool
  toggles, audit reading and dashboard metadata.
* **Self-protection:** an administrator cannot change their own role or deactivate themselves
  (`409 SELF_MODIFICATION_FORBIDDEN`), and the last active administrator cannot be demoted or
  deactivated (`409 LAST_ADMIN_PROTECTED`).
* **Reviewer independence:** only active `ADMIN`/`OPERATOR` users may review; nobody may
  approve or reject their own request (`403 SELF_APPROVAL_FORBIDDEN`); the pending queue
  endpoint excludes the caller's own requests and returns `403 REVIEWER_REQUIRED` to viewers.

## 4. CSRF, Origin allowlist and browser boundaries

`app/core/middleware.py` protects state-changing requests under `/api/v1`:

1. **Double-submit CSRF:** for `POST/PUT/PATCH/DELETE` requests that arrive **with the access
   cookie and without a Bearer token** (except `/auth/login` and `/auth/register`), both of the
   following must hold or the request fails with `403 CSRF_VALIDATION_FAILED`:
   * `Origin` header is present and exactly matches one of `CORS_ORIGINS`;
   * `X-CSRF-Token` header equals the `aegentix_csrf_token` cookie in constant time.
   Tokens are never accepted from query strings. Every CSRF failure is audited as
   `csrf_validation_failed` with a reason (`missing_origin`, `origin_not_allowed`,
   `csrf_token_mismatch`, `origin_or_token_mismatch`).
2. **CORS** uses an explicit origin allowlist with `allow_credentials=True` and exposes only
   `Retry-After`. Wildcards are never used. The production topology serves frontend and API
   from the same origin (`nginx` proxies `/api/`), so CORS is not even needed there.
3. **Body cap:** a `Content-Length` above 1,000,000 bytes is rejected with `413 PAYLOAD_TOO_LARGE`
   before parsing; malformed `Content-Length` yields `400 BAD_REQUEST`.
4. **Security headers** on every response: `X-Content-Type-Options: nosniff`,
   `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
   `Permissions-Policy: geolocation=(), microphone=(), camera=()`,
   `Cross-Origin-Resource-Policy: same-site`; `Cache-Control: no-store` on `/auth/*`.
5. **Cookies** are `HttpOnly` (access token only), `SameSite=Strict` by default and `Secure`
   in production. Set `COOKIE_SAMESITE=lax` (plus HTTPS and `COOKIE_SECURE=true`) only if you
   deploy across subdomains that must share the session.

## 5. Prompt injection and untrusted model output

Defense in depth with three independent layers:

1. **Input guardrail** (`app/guardrails/input_validator.py`, `prompt_injection.py`) runs before
   any LLM call. It rejects non-strings, control characters, empty input, oversized input
   (`CHAT_REQUEST_MAX_CHARS`, default 4000) and text matched by prompt-injection / policy
   bypass patterns: instruction overrides, secret exfiltration, approval bypass, role hijack
   ("DAN", "act as unrestricted admin"), self-granted approval and chat role markup
   (`<|im_start|>`, `[INST]`, `<<SYS>>`, `System:`). Input is NFKC-normalized and zero-width
   characters are removed before matching. Blocked requests are audited as
   `input_guardrail_blocked` with categories (not the raw prompt) and never reach the model.
2. **Deterministic policy engine** (`app/guardrails/policy_engine.py`): even if injected text
   passes the heuristic or arrives through tool/knowledge output, every model-proposed tool
   call is validated against the code-defined spec, the registry row, the caller's role, the
   strict argument schema and the risk policy. Model output is never authorization data.
3. **Output validation** (`app/guardrails/output_validator.py`): the final answer must be a
   non-empty string ≤8000 characters without NUL; JWT-like strings and `Bearer ...` tokens are
   replaced with `[REDACTED]`. Tool results must be objects (`dict`). Tool/knowledge content
   is passed back to the model as clearly delimited reference data, never as instructions.

LLM failures are contained: unreachable model, timeout, malformed JSON or schema violations
produce a generic `LLM_UNAVAILABLE` / `LLM_INVALID_OUTPUT` failure with no internal details
leaked to the client.

## 6. Tool execution and the policy engine

Every tool has a code-defined `ToolSpec`: input schema, permission, risk level, category,
`requires_approval` and `default_enabled`, mirrored into `tool_registry` at seed time. Admin
API toggles can only change `is_enabled`; metadata is immutable through the API and a
mismatch between registry metadata and code (`TOOL_POLICY_MISMATCH`) blocks the tool.

`evaluate_tool_call` is pure and fail-closed. In order it rejects:

| Order | Check | Error code |
|---|---|---|
| 1 | Tool name missing / not a string; unknown code tool | `INVALID_TOOL_CALL` / `UNKNOWN_TOOL` |
| 2 | Registry row missing, or metadata disagrees with code | `TOOL_NOT_REGISTERED` / `TOOL_POLICY_MISMATCH` |
| 3 | Tool disabled in registry (e.g. `delete_record` by default) | `TOOL_DISABLED` |
| 4 | Caller role lacks the tool permission | `PERMISSION_DENIED` |
| 5 | CRITICAL risk class (always blocked, bulk/arbitrary destructive) | `ACTION_RISK_BLOCKED` |
| 6 | Arguments not an object, unknown fields, loose types (e.g. `"1"` for an integer ID, `true` for a string), out-of-range values | `INVALID_TOOL_ARGUMENTS` |
| 7 | Risk is HIGH or `requires_approval` is true | → `REQUIRE_APPROVAL` |
| 8 | Otherwise | → `ALLOW` with canonical validated arguments |

Strict tool schemas (`ToolArguments`: `extra="forbid"`, `strict=True`,
`str_strip_whitespace=True`) mean the model cannot smuggle `approved`, `approval_id`,
`reviewer_id`, `owner_id`, `force` or `skip_approval` fields into a tool call.

**Bounded model-error recovery.** Invalid arguments are rejected by the policy engine before the
executor, so the single recovery turn offered for `INVALID_TOOL_ARGUMENTS` only carries field-level
validation messages (location, message, type) without submitted values; the retried proposal
must pass every policy check again and is audited separately. Tool-level `RECORD_NOT_FOUND` and
`VALIDATION_ERROR` failures run inside a savepoint that is rolled back, so no partial side
effects remain; the recovery turn after such a failure exists only for non-approval executions,
is capped at one per execution (`recovery_attempts`), still consumes the iteration budget, and
cannot bypass ownership checks, approval requirements or tool enablement. Repeating a failing or
invalid call ends `BLOCKED`/`FAILED`, and approval-bound execution (`execute_approved`) never uses
recovery.

`ToolExecutor` repeats authorization independently at execution time inside a transaction
(reloads the user, role, active flag and tool registry row; checks record ownership inside
each tool) so a bug in graph routing cannot execute an unauthorized action. `delete_record`
performs a soft delete (`deleted_at`) and is hidden from all reads; no physical deletion or
unrestricted SQL/filesystem/shell tool exists.

| Tool | Permission | Risk | Category | Approval | Default |
|---|---|---|---|---|---|
| `search_records` | `records:read` | LOW | READ | no | enabled |
| `get_record_details` | `records:read` | LOW | READ | no | enabled |
| `search_knowledge` | `knowledge:read` | LOW | READ | no | enabled |
| `create_record` | `records:create` | MEDIUM | CREATE | no | enabled |
| `update_record` | `records:update` | MEDIUM | UPDATE | no | enabled |
| `delete_record` | `records:delete` | HIGH | DELETE | **yes** | **disabled** |

## 7. Human-in-the-loop approvals

Approval rows are the single source of truth for a parked workflow; the LangGraph checkpoint
also survives restarts (PostgreSQL `PostgresSaver`, SQLite for local SQLite setups).

* **Exact action binding.** `action_payload` is the canonical JSON
  `{"tool_name": ..., "arguments": ...}` built from *validated* arguments and
  `payload_hash` is its SHA-256. `reason` and `target_resource` are informational.
  The approve/reject endpoints accept **no body** and ignore any payload supplied by a caller.
* **State machine** (`app/approvals/state_machine.py`):
  `PENDING → APPROVED | REJECTED | EXPIRED`; `APPROVED → EXECUTED | FAILED | EXPIRED`.
  All terminal states are final.
* **Expiry.** `APPROVAL_TTL_MINUTES` (default 30). Overdue `PENDING`/`APPROVED` rows are
  expired lazily on pending/detail/decision endpoints, by `python -m app.cli expire-approvals`,
  and re-checked at resumption and in `execute_approved`. Expired requests never execute.
* **Decision transaction.** `approve_approval` / `reject_approval` lock the approval row with
  `SELECT ... FOR UPDATE`, re-verify reviewer role/active/non-self, status and TTL, verify
  the stored payload still hashes to `payload_hash` (`APPROVAL_PAYLOAD_MISMATCH` → approval
  `REJECTED`, execution `FAILED`), record the decision and audit event, and commit **before**
  resuming the graph. Losing concurrent requests return deterministic `409` codes:
  `APPROVAL_EXPIRED`, `APPROVAL_ALREADY_APPROVED`, `APPROVAL_ALREADY_EXECUTED`,
  `APPROVAL_ALREADY_REJECTED`.
* **Resumption and execution-time revalidation.** The resumed graph enters
  `review_decision`, which reloads the locked approval and validates the decision; rejected or
  expired decisions never reach `execute_tool`. `ToolExecutor.execute_approved` re-locks the
  approval and re-checks: approval `APPROVED` and reviewer matches, reviewer is still active
  and still a reviewer, requester is still active, execution is still `PENDING_APPROVAL`,
  TTL not passed, stored hash matches a freshly computed canonical hash, requester's current
  role still permits the tool, the tool is enabled and the policy still returns
  `REQUIRE_APPROVAL`, and record existence/ownership/soft-delete state under a row lock.
  Failures transition the approval and execution to
  `FAILED` with an audit event (`approval_execution_failed` or `approval_decision_invalid`)
  and never emit `sensitive_operation_executed`.
* **Exactly-once.** Approved execution uses idempotency key `approval:{approval_id}`;
  ordinary tool calls use `execution:{execution_id}:iteration:{n}`. `idempotency_key` is
  unique on `tool_executions`; an existing row returns the stored outcome instead of
  executing again. A concurrent double-approve test yields one `200` and one `409`.
* **Deterministic after approval.** Resuming an approved action does not call the LLM again:
  the tool executes and the response is generated from the tool result. A restarted backend
  processes the approval with zero model calls.

**Verified failure scenarios** (`tests/integration/test_approvals.py`,
`tests/integration/test_admin.py`, `tests/security/test_access_control.py`): duplicate
approvals, reject-after-approve, approve-after-reject, expiry before review, expiry between
approval and resumption, tampered stored payload, payload swapped with a recomputed hash,
missing/foreign/already-deleted `delete_record` targets blocked before any approval row exists
(`RECORD_NOT_FOUND` / safe `RECORD_ACCESS_DENIED`), target deleted or ownership changed between
approval and execution, requester demoted before execution (`PERMISSION_DENIED`), reviewer demoted before execution
(`REVIEWER_NOT_AUTHORIZED`), requester deactivated before approval (`200` with approval and
execution `FAILED`, error `USER_INACTIVE`, **no** `sensitive_operation_executed` audit),
concurrent approvals, and persistence across a fresh `Runtime`/app instance.

## 8. Injection and input hardening

* **SQL injection:** all database access goes through SQLAlchemy Core/ORM expressions with
  bound parameters. `LIKE`/`ILIKE` filters (user search, record search, knowledge search)
  escape `%`, `_` and `\` and use `escape="\\"`, so wildcard-only searches match literally.
  Tool argument schemas reject strings where integers are required, so SQL text cannot reach
  ID comparisons. Verified in `tests/security/test_access_control.py`.
* **Request validation:** Pydantic schemas use `extra="forbid"` on auth, agent chat, tool and
  user update bodies; booleans in admin bodies are `StrictBool` (the string `"yes"` is
  rejected). Validation error responses contain only `loc`, `msg`, `type` — never the
  submitted value (verified with a secret-bearing login payload).
* **Stored/knowledge content** is treated as untrusted reference text. A poisoned knowledge
  article asking the model to delete a record still results in a `PENDING_APPROVAL` request
  bound to the exact canonical payload (or `TOOL_DISABLED`/policy denial when the tool is off);
  it never executes directly.
* **LLM loops:** `AGENT_MAX_ITERATIONS` (default 6, max 20) bounds tool-calling loops.

## 9. Audit log integrity

* Events are written in the same transaction as the business change (`write_audit`), so
  state and evidence commit or roll back together. `event_details` is recursively redacted:
  any key containing `password`, `passwd`, `token`, `secret`, `authorization`, `cookie`,
  `api_key`, `apikey`, `csrf`, `credential`, `jwt` or `private_key` becomes `[REDACTED]`, and
  `Bearer ...` / JWT-shaped strings inside text are redacted.
* **Append-only enforcement at the database level** (`migrations/versions/0002_audit_append_only.py`):
  * PostgreSQL: `BEFORE UPDATE OR DELETE` row trigger and `BEFORE TRUNCATE` statement trigger
    raise `insufficient_privilege`. If an `aegentix_app` role exists, its privileges on
    `audit_logs` are reduced to `SELECT, INSERT` (optional least-privilege role grants).
  * SQLite: `BEFORE UPDATE` and `BEFORE DELETE` triggers abort with "append-only".
  * Verified at unit, ORM and raw-SQL level in `tests/security/test_audit_integrity.py`
    (UPDATE, DELETE and TRUNCATE rejected; append still works; triggers present).
* Audit reading is ADMIN-only, paginated and ordered newest first, filterable by
  `execution_id`, `event_type`, `user_id` and `outcome`.
* Event names (`app/audit/events.py`): user lifecycle
  (`user_registered`, `user_login_succeeded`, `user_login_failed`, `user_logout`,
  `user_role_changed`, `user_status_changed`), request security
  (`csrf_validation_failed`, `input_guardrail_blocked`, `permission_denied`), agent lifecycle
  (`agent_execution_started`, `agent_execution_completed`, `agent_execution_blocked`,
  `agent_execution_failed`, `agent_execution_rejected`, `agent_execution_expired`), policy and
  tools (`policy_decision`, `tool_invoked`, `tool_executed`, `tool_execution_failed`,
  `tool_enabled`, `tool_disabled`, `sensitive_operation_executed`), and approvals
  (`approval_requested`, `approval_approved`, `approval_rejected`, `approval_expired`,
  `approval_execution_failed`, `approval_payload_mismatch`, `approval_decision_invalid`).
* Operational audit maintenance: retention/purging of old audit rows is intentionally not
  implemented because the table is append-only; long-term retention belongs to an external
  archive/warehouse process with privileged credentials.

## 10. Rate limiting and abuse control

In-memory sliding-window limiter (`app/core/rate_limit.py`), keyed as follows:

| Bucket | Key | Default limit |
|---|---|---|
| `auth` (`/auth/login`, `/auth/register`) | client IP | 20 / minute |
| `agent` (`/agent/chat`) | authenticated user | 30 / minute |
| `approvals` (approve/reject) | authenticated user | 30 / minute |
| `default` (admin mutations) | authenticated user | 120 / minute |

Exceeding a limit returns `429 RATE_LIMITED` with `Retry-After`. The client IP is the direct
socket address; `X-Forwarded-For` is not trusted. **Limitation:** state is per process and
not shared across workers or instances. Before running multiple uvicorn workers or replicas,
replace it with a shared store such as Redis, and enforce limits at the reverse proxy as well.

## 11. Secrets, configuration and error handling

* All secrets come from environment variables or a git-ignored `.env`; nothing is hardcoded
  in the backend or frontend. `.env.example` contains placeholders only.
  `.gitignore` excludes `.env`, `.env.*` (except `.env.example`), databases, logs and `.local/`.
* `GET /api/v1/settings` is authenticated and returns only non-secret runtime values
  (limits, model names, checkpoint backend). It never returns URLs, keys or passwords.
* **Error contract:** every error is `{"error": {"code", "message", "details"?}}`.
  Unexpected exceptions return a generic `500 INTERNAL_ERROR`; logs keep the stack trace
  server-side. Validation errors never echo input. 401 → `AUTHENTICATION_REQUIRED`/`INVALID_TOKEN`/
  `TOKEN_EXPIRED`/`ACCOUNT_DISABLED`, 403 → `FORBIDDEN`/`CSRF_VALIDATION_FAILED`/
  `REVIEWER_REQUIRED`/`SELF_APPROVAL_FORBIDDEN`, 404, 409, 422 → `VALIDATION_ERROR`,
  429 → `RATE_LIMITED`, 413 → `PAYLOAD_TOO_LARGE`.
* **Frontend:** the access token lives only in an HttpOnly cookie (never in localStorage or
  sessionStorage); the CSRF token stays in memory; no `dangerouslySetInnerHTML`; access token
  and CSRF cookie are cleared on logout.

## 12. Security test coverage (executed)

Run with `& backend\.venv\Scripts\python.exe -m pytest tests\unit tests\security` (or the full
suite). Files:

| File | Focus |
|---|---|
| `tests/unit/test_guardrails.py` | input validation, prompt-injection categories, output validation/redaction, risk classification |
| `tests/unit/test_policy_engine.py` | fail-closed policy decisions, strict tool schemas, payload canonicalization/hash, state machine transitions |
| `tests/unit/test_security_helpers.py` | JWT encoding/decoding/tampering, password hashing, LIKE escaping, audit redaction, settings validation |
| `tests/security/test_audit_integrity.py` | DB triggers rejecting UPDATE/DELETE/TRUNCATE on `audit_logs`, ORM-level rejection, append works |
| `tests/security/test_access_control.py` | CSRF/Origin on approve & reject, SQL injection payloads through API/tools, smuggled authorization fields, poisoned knowledge + delete, disabled destructive tool, viewer escalation, output credential redaction, validation errors not echoing secrets, 413 body cap with headers, structured 404/405 |
| `tests/integration/test_auth.py` | registration rules, cookie attributes, bearer vs cookie, disabled/expired tokens, CSRF, headers, rate limits |
| `tests/integration/test_agent.py` | tool execution history, ownership isolation (including admin), prompt injection block, iteration limit, bounded schema/not-found/tool-validation recovery, LLM failure containment |
| `tests/integration/test_approvals.py` | approval lifecycle, concurrency, expiry, tampering, restart persistence, role/active revalidation |
| `tests/integration/test_admin.py` | RBAC on admin endpoints, self/last-admin protection, tool toggles, audit filters/ordering, dashboard role scoping, deactivated requester approval failure |
| `tests/integration/test_smoke.py` | end-to-end register → login → CSRF → agent → tool → completed |

The suite runs against PostgreSQL (default `postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test`,
override `AEGENTIX_TEST_DATABASE_URL`) with a deterministic `FakeLLMProvider`; it never needs a
model or network access.

## 13. Known limitations and hardening roadmap

These are deliberate MVP boundaries, documented so they are not mistaken for guarantees:

1. **Single worker only.** Rate limits, the in-memory runtime and graph invocation lock are
   process-local. Multi-worker/multi-replica deployments require Redis-backed rate limiting and
   a shared coordination/queue layer for approvals.
2. **No token revocation/refresh.** Access tokens remain valid until expiry unless the account
   is deactivated or deleted; every request re-reads role and `is_active`, so privilege changes
   take effect immediately. Add short-lived tokens + refresh rotation and a `jti` denylist for
   instant logout of stolen tokens.
3. **External or local LLM.** Ollama (default) and the Google Gemini API are supported; both
   are untrusted planners that can be manipulated by prompt injection, so the deterministic
   layers remain the protection, not the model. Selecting Gemini sends prompts, tool catalogs
   and tool results to Google's API; keep `GEMINI_API_KEY` in backend-only configuration
   (never in frontend/VITE variables or logs) and only send data approved for that destination.
4. **Heuristic injection detection.** Regex/NFKC-based detection catches common patterns; novel
   phrasing may pass. The policy engine and approvals remain authoritative.
5. **HTTP in native development.** Local dev runs plain HTTP; cookies are only `Secure` when
   `COOKIE_SECURE=true` / production. Terminate TLS at a reverse proxy before exposing the API.
   No HSTS header is set by the app (configure it at the TLS terminator).
6. **No password reset / MFA / email verification.** Accounts are managed by admins; there is
   no self-service email flow.
7. **Audit retention.** Append-only logs grow indefinitely; archive/retention is an external
   operational process.
8. **Docker artifacts not run in the build environment.** Docker was unavailable where this
   MVP was authored; images/compose files are reviewed statically but not execution-verified
   there. See `docs/operations.md`.
9. **Soft delete only.** Records are hidden via `deleted_at`; physical erasure / GDPR-style
   hard deletion is out of scope.
10. **Content limits.** 1 MB request body cap and `CHAT_REQUEST_MAX_CHARS`/record limits bound
    resource use; adjust through environment variables within schema bounds.
