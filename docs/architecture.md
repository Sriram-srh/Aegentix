# AEGENTIX Architecture

> **Intelligent Agents. Secured Actions.**

AEGENTIX is a secure AI agent orchestration platform. An LLM may *propose* actions, but the
application decides whether they are allowed, whether a human must approve them, and whether
they actually execute. This document describes how the pieces fit together.

## 1. Design principles

1. **The model is never the authority.** LLM output is untrusted structured input. Tool
   permissions, ownership checks, risk policy and approvals are enforced deterministically in
   backend code.
2. **Deny by default.** Unknown tools, unknown roles, critical-risk actions, disabled tools,
   ambiguous arguments and stale or tampered approvals all fail closed.
3. **Ownership is not a role.** No role, including `ADMIN`, can read or mutate another user's
   records, sessions, executions or chat history through the agent API.
4. **Every sensitive action is bound to an exact payload.** An approval authorizes one
   canonical `{tool_name, arguments}` document (SHA-256 hashed); any change requires fresh
   approval. Approved actions execute at most once.
5. **Everything important is audited.** Requests, policy decisions, approvals, tool
   executions, failures and security events are written to an append-only audit log.

## 2. Request lifecycle

```
User / Browser
     │  HTTPS (cookie + CSRF header, or Bearer JWT for API clients)
     ▼
FastAPI + middleware ── security headers, body cap (1 MB), CSRF/Origin allowlist
     │
     ├─► Auth & RBAC dependencies (JWT → DB user; active flag + current role re-read every request)
     │
     └─► /api/v1/agent/chat  (rate limit per user)
             │
             ▼
     AgentService.chat
       1. Validate message with input guardrails (size, control chars, prompt-injection patterns)
       2. Create / load AgentSession (owned by caller) and AgentExecution
       3. Audit AGENT_EXECUTION_STARTED
       4. Load recent COMPLETED history in this session
       5. Run the LangGraph workflow (checkpointed per execution thread)
       6. Persist terminal state, tool traces and audit events; return ChatResponse
```

Other API groups (`/tools`, `/approvals`, `/users`, `/audit-logs`, `/dashboard`, `/settings`,
`/health`) follow the same pattern: route → Pydantic schema → dependency-enforced auth/RBAC →
service → SQLAlchemy session. Route handlers stay thin.

## 3. Agent workflow (LangGraph)

The graph is compiled once per `Runtime` (`app/agents/graph.py`, `AgentGraphRunner`) with a
`StateGraph(AgentState)`:

```
                 ┌──────────────────────────────┐
                 ▼                              │
START ──► agent ──► policy ──ALLOW──► execute_tool
             ▲          │                    │
             │          ├─REQUIRE_APPROVAL──► request_approval ─► await_approval (interrupt)
             │          │                                               │ (resume with decision)
             │          └─BLOCK──► END                                 ▼
             │                                                review_decision
             │                                                  │ approved │ rejected/expired/invalid
             └──────────── (tool ok, loop back) ◄──────── execute_tool    ▼
                                                                          END
```

### Nodes

| Node | Responsibility |
|---|---|
| `agent` | Calls the configured LLM provider with the system prompt, policy summary, recent session history and tool results so far. Validates the structured `AgentDecision` (`final` or `tool_call`). Validates/redacts final text with the output guardrail. Increments the iteration counter and enforces `agent_max_iterations` (default 6). |
| `policy` | Loads the tool registry row and runs `evaluate_tool_call(tool_name, raw_arguments, user.role, registry_row)`. Outcomes: `ALLOW`, `REQUIRE_APPROVAL`, `BLOCK`. For approval-gated tools with resource preconditions (such as `delete_record`), runs the tool's backend `preflight` check and returns `BLOCKED` (`RECORD_NOT_FOUND` / `RECORD_ACCESS_DENIED`) before any approval can be created. Audits `policy_decision` (and `permission_denied` for authorization denials). |
| `request_approval` | Re-runs the tool's `preflight` check inside the approval transaction, then builds the canonical payload `{ "tool_name", "arguments" }` from validated arguments, computes its SHA-256 hash, persists an `ApprovalRequest` (`PENDING`, TTL from `APPROVAL_TTL_MINUTES`, default 30 min) and sets the execution to `PENDING_APPROVAL`. Audits `approval_requested`. Invalid targets never create an approval row. |
| `await_approval` | Calls LangGraph `interrupt(...)`; the checkpoint is persisted so the workflow can pause indefinitely and survive process restarts. |
| `review_decision` | On resume, locks the approval row, re-verifies the decision, state, TTL, stored payload hash, reviewer role/active status/non-self approval and that the execution is still `PENDING_APPROVAL`. |
| `execute_tool` | For approved actions, calls `ToolExecutor.execute_approved` (approval-bound path). Otherwise, calls `ToolExecutor.execute_without_approval` with an execution+iteration idempotency key. |

**Bounded recovery.** The tool catalog built in `agent` includes each argument's JSON type,
required/optional status, bounds and default from the strict args model. When `policy` blocks a
proposal with `INVALID_TOOL_ARGUMENTS` (no tool ran), the graph routes back to `agent` with only
field-level validation errors and error codes in `completed_steps` (submitted values are never
echoed). When a non-approval tool execution fails with `RECORD_NOT_FOUND` or `VALIDATION_ERROR`,
the savepoint has rolled back and the graph likewise returns to `agent` so it can explain the
failure (or make a corrected call, within the iteration cap). `AgentState.recovery_attempts`
(`MAX_RECOVERY_ATTEMPTS = 1`) permits at most one such recovery turn per execution; the next
invalid or failing proposal is terminal (`BLOCKED` / `FAILED`) and every proposal is
policy-checked and audited independently. Approval-bound execution never takes this path.

### State and checkpointer

State (`app/agents/state.py`) tracks execution/session/user IDs, iteration count, proposed tool
call, validated arguments, policy outcome, approval ID, steps/tool results, recovery attempts
and terminal status.

* Thread ID: `execution:{execution_id}`.
* Backend (`checkpoint_backend=auto`): PostgreSQL (`PostgresSaver`) when `DATABASE_URL` is a
  PostgreSQL URL (auto-setup via `setup()`), otherwise SQLite (`SqliteSaver`).
* A new execution per chat turn is checkpointed in the same database as application data. A
  pending approval's graph state therefore survives a backend restart; the new process resumes
  from `await_approval` with only the approval ID, decision and reviewer ID.
* Invocations are serialized through a process-local lock in `AgentGraphRunner`; the backend is
  designed for a single uvicorn worker for the MVP.

### LLM provider

`app/agents/provider.py` defines a narrow provider interface (`decide(messages) -> AgentDecision`) with
two implementations:

* **Ollama (default, local)** via `langchain-ollama` (`ChatOllama`), configured by
  `OLLAMA_BASE_URL`, `OLLAMA_MODEL` (default `qwen3:4b`), `LLM_REASONING`, timeout, temperature
  and token limit. Thinking is disabled by default (`LLM_REASONING=false`) so Qwen3 spends its
  token budget on the JSON decision rather than hidden reasoning; set `LLM_REASONING=true` only
  with a sufficient `LLM_MAX_TOKENS` and expect much longer turns (non-thinking models such as
  `llama3.2:3b` reject the thinking flag and require `false`). `LLM_TIMEOUT_SECONDS` is the HTTP
  idle timeout between streamed chunks rather than a total turn cap; total generation is bounded by
  `LLM_MAX_TOKENS` (default 4096, including reasoning tokens when enabled).
* **Google Gemini API** via `langchain-google-genai` (`ChatGoogleGenerativeAI`), selected with
  `LLM_PROVIDER=gemini` and configured by `GEMINI_API_KEY`, `GEMINI_MODEL` (default
  `gemini-3.5-flash-lite`), timeout, temperature and token limit. The key is a backend-only
  secret (`SecretStr`, loaded from the git-ignored `.env`) and is never returned by `/settings`,
  logged or exposed to the frontend. When this provider is enabled, prompts, tool catalogs and
  tool results are sent to Google's API; use it only for data approved for that destination.

Both providers use LangChain structured output constrained to the `AgentDecision` JSON schema;
the response is parsed and validated by Pydantic (`extra="forbid"`), then re-validated
independently by the policy engine. Empty, truncated, malformed or schema-invalid output maps to
`LLM_INVALID_OUTPUT` (safe message, no action taken); connection, timeout, authentication and
other transport failures map to `LLM_UNAVAILABLE`. Internal exception details are only logged by
type and never returned to clients. Startup fails with a clear validation error if
`LLM_PROVIDER=gemini` is set without `GEMINI_API_KEY`.

Tests inject a deterministic `FakeLLMProvider` that replays scripted decisions, so the backend
suite never needs a running model.

## 4. Tools and the policy engine

Tools are code-defined (`app/tools/implementations/`), registered in the `tool_registry` table,
and independently validate arguments with strict Pydantic models (`extra="forbid"`, strict types).

| Tool | Permission | Risk | Category | Approval | Enabled by default |
|---|---|---|---|---|---|
| `search_records` | `records:read` | LOW | READ | no | yes |
| `get_record_details` | `records:read` | LOW | READ | no | yes |
| `search_knowledge` | `knowledge:read` | LOW | READ | no | yes |
| `create_record` | `records:create` | MEDIUM | CREATE | no | yes |
| `update_record` | `records:update` | MEDIUM | UPDATE | no | yes |
| `delete_record` | `records:delete` | HIGH | DELETE | **yes** | **no** |

`evaluate_tool_call` is pure and deterministic. In order, it rejects:

1. Missing/invalid tool name (`INVALID_TOOL_CALL`), unknown code tool (`UNKNOWN_TOOL`).
2. Missing registry row (`TOOL_NOT_REGISTERED`) or registry metadata that disagrees with the
   code-defined spec (`TOOL_POLICY_MISMATCH`).
3. Disabled tool (`TOOL_DISABLED`).
4. Role lacking the tool's permission (`PERMISSION_DENIED`).
5. CRITICAL-risk actions (`ACTION_RISK_BLOCKED`).
6. Invalid arguments against the strict tool schema (`INVALID_TOOL_ARGUMENTS`; validation
   messages never echo submitted values).
7. Otherwise: a tool whose risk level is HIGH or that declares `requires_approval` returns
   `REQUIRE_APPROVAL`; everything else returns `ALLOW` with canonical validated arguments.

Action classification follows the product policy: reads and knowledge search are automatic;
record creation is policy-controlled (OPERATOR/ADMIN); updates require permission and strict
ownership; deletion requires explicit human approval and is disabled until an administrator
enables it; critical/bulk destructive actions are blocked.

`owner_id` and soft-delete checks also run before any delete approval is created: `delete_record`
rejects missing or already-deleted records with `RECORD_NOT_FOUND`, and another user's record
with a safe `RECORD_ACCESS_DENIED` response before an `ApprovalRequest` can be inserted. The
same ownership/existence check is repeated under a row lock immediately before the soft delete
is applied.

A second independent authorization check runs inside `ToolExecutor` at execution time
(reloading the user, role, active flag, registry row and ownership), so even a bug in graph
routing cannot execute an unauthorized tool.

## 5. Ownership and data isolation

* Records are owned by `owner_id`. Every record tool filters by `owner_id == ctx.user_id` and
  `deleted_at IS NULL`. Deletion is a soft delete (`deleted_at` timestamp); deleted rows are
  never returned and the action is not physically destructive.
* Sessions and executions carry `user_id`; listing and detail queries are scoped to the caller.
  A caller cannot attach a new message to another user's session (404).
* Admin APIs manage platform configuration (users, tool toggles, audit reading, dashboard
  metadata) but never expose other users' records or conversations.
* LIKE-based searches escape `%`, `_` and `\` so user input is matched literally.

## 6. Human-in-the-loop approvals

Approval state machine (`app/approvals/state_machine.py`):

```
PENDING ──► APPROVED ──► EXECUTED (terminal)
   │             ├─────► FAILED   (terminal: execution-time revalidation failed)
   │             └─────► EXPIRED  (terminal: TTL passed before execution)
   ├──► REJECTED (terminal)
   └──► EXPIRED  (terminal)
```

Key mechanics:

* **Immutable binding.** `ApprovalRequest.action_payload` stores the canonical action; `payload_hash`
  stores its SHA-256. Request bodies sent to approve/reject are ignored.
* **Review rules.** Only active `ADMIN`/`OPERATOR` users may review; nobody may approve or reject
  their own request (`SELF_APPROVAL_FORBIDDEN`); the pending queue excludes the caller's own requests.
* **Locking and concurrency.** Decisions lock the approval row with `SELECT ... FOR UPDATE` in the
  same transaction that records the decision, transitions only from `PENDING`, and commit before
  resuming the graph. Concurrent approve attempts yield one success and one `409`.
* **Expiry.** Overdue `PENDING`/`APPROVED` requests are expired lazily on approval reads/decisions
  and by `python -m app.cli expire-approvals`; an approval that expires before resumption or before
  execution never executes.
* **Execution-time revalidation.** `ToolExecutor.execute_approved` re-locks the approval and checks:
  approved status and reviewer identity, reviewer still active and still a reviewer, requester
  still active, execution still `PENDING_APPROVAL`, TTL, stored payload hash, canonical payload hash,
  current requester role permission, tool enabled and policy still `REQUIRE_APPROVAL`, and record
  ownership.
* **Exactly-once.** `tool_executions.idempotency_key` is unique (`approval:{approval_id}` for
  approved actions, `execution:{id}:iteration:{n}` otherwise). The tool row and record mutation are
  committed atomically in a savepoint-backed transaction. A replay returns the stored outcome and
  never executes again.
* **Rejected or expired requests never execute**, and terminal statuses cannot be reviewed again.

## 7. Audit subsystem

`write_audit` appends an `audit_logs` row in the caller's transaction (so business state and audit
evidence commit atomically). Event names are centralized in `app/audit/events.py`; sensitive keys
and token-like strings are redacted by `app/audit/redaction.py` before persistence.

Database-level append-only enforcement (`migrations/versions/0002_audit_append_only.py`):

* PostgreSQL `BEFORE UPDATE OR DELETE` row trigger and `BEFORE TRUNCATE` statement trigger raise
  `insufficient_privilege`. When the optional least-privilege role `aegentix_app` exists, its
  privileges are reduced to `SELECT, INSERT` on `audit_logs`.
* SQLite equivalents (`BEFORE UPDATE`, `BEFORE DELETE`) are installed for lightweight local use.

Audit logs are read through the admin-only API with filters for execution, event type, user and
outcome. The API lists newest first.

## 8. Data model

```
users 1───* agent_sessions 1───* agent_executions 1───* tool_executions
  │                                   │  │                    │
  │                                   │  └──* approval_requests│
  │                                   │         │             │
  └──────────────* records            └──* audit_logs          │
                                                                 │ (approval_id)
                                                                 └─────────────┘
knowledge_articles (shared read-only seed data, no ownership)
tool_registry (metadata + admin is_enabled toggle)
```

| Table | Purpose / notable columns |
|---|---|
| `users` | `username`, `email`, Argon2 `password_hash`, `role` (`ADMIN/OPERATOR/VIEWER`), `is_active`, timestamps. |
| `agent_sessions` | Conversation container per user (`session_name`, `status`, timestamps). |
| `agent_executions` | One chat turn: `request`, `response`, `execution_status`, `error_code`, timestamps. |
| `tool_registry` | Code-registered tools and admin toggle (`is_enabled`); metadata is immutable through the API. |
| `tool_executions` | Per-tool attempt: arguments, result, status, risk, `requires_approval`, optional `approval_id`, unique `idempotency_key`, error info, timestamps. |
| `approval_requests` | One pending/decided request bound to an execution: canonical JSON payload, SHA-256 `payload_hash`, `target_resource`, `reason`, `risk_level`, `status`, requester/reviewer, timestamps, `expires_at`, `executed_at`. |
| `audit_logs` | Append-only event stream with optional `execution_id`/`user_id`, event type, outcome, resource and redacted JSON details. |
| `records` | User-owned records (`owner_id`, title, content, category, `deleted_at` soft delete). |
| `knowledge_articles` | Shared seeded reference articles returned by `search_knowledge` as untrusted data. |
| LangGraph checkpoint tables | Managed by `PostgresSaver.setup()` / `SqliteSaver` (e.g. `checkpoints`, `checkpoint_blobs`, `checkpoint_writes`). |

All timestamps are stored in UTC. Schema changes are managed exclusively by Alembic.
`app/db/seed.py` seeds the six tools and shared knowledge articles idempotently without
overwriting an administrator's enabled/disabled toggle.

## 9. Backend module map

```
backend/app/
├── main.py               app factory, middleware, lifespan
├── asgi.py               uvicorn entrypoint (app.asgi:app)
├── cli.py                seed | seed-demo | create-admin | expire-approvals
├── core/                 config, runtime wiring, security (JWT/passwords), permissions,
│                         database, rate limit, exceptions + error handlers, middleware, logging
├── api/                  deps.py (auth/RBAC dependencies) and v1 endpoints
├── agents/               provider abstraction, prompts, state, graph, checkpointer
├── guardrails/           input validation, prompt-injection detection, policy engine,
│                         permission checker, risk classification, output validation/redaction
├── tools/                base contracts, registry, executor, six implementations
├── approvals/            pure approval state machine
├── services/             business logic (auth, users, agent, approvals, executions, tools,
│                         audit, dashboard) + serializers
├── audit/                event names, writer, redaction, LIKE escaping
├── models/               SQLAlchemy 2.0 models and enums
├── schemas/              Pydantic request/response models
└── db/seed.py            idempotent seed data (seed_demo.py: opt-in local mock data)
```

## 10. Frontend architecture

The frontend is a TypeScript React single-page application (Vite + Tailwind CSS + React Router).
It talks only to the backend REST API using same-origin cookies and the double-submit CSRF
header. See `frontend/` for details:

* `src/api/client.ts` centralizes fetch, credentials, CSRF header injection and structured error
  parsing (`ApiError` with `status`, `code`, `message`, `details`).
* `src/context/AuthContext.tsx` bootstraps identity from `GET /auth/me` (which also returns the
  CSRF token for cookie sessions) and exposes login/register/logout.
* `src/context/ThemeContext.tsx` persists light/dark preference.
* Role-aware navigation and action controls are a usability layer only; the backend enforces
  every permission. Unauthorized API responses are shown as clear errors.
* The "Signed Operations" visual system treats the approval dossier as the primary artifact:
  exact payload, SHA-256 binding, risk classification and explicit confirmation dialogs before
  approve/reject.

## 11. Deployment topology

Two supported local topologies:

1. **Native development** — PostgreSQL, the FastAPI backend (`uvicorn app.asgi:app` on port 8000,
   no TLS) and Vite dev server on port 5173 with `/api` proxied to the backend. When Ollama is
   selected it runs on the host; with `LLM_PROVIDER=gemini` the backend calls the Gemini API
   over outbound HTTPS.
2. **Docker Compose** — `db` (PostgreSQL 17), `backend` (image built from `backend/Dockerfile`,
   runs `alembic upgrade head` then uvicorn on port 8000) and `frontend` (nginx serving the
   built SPA on port 5173 and reverse-proxying `/api/` to `backend:8000`). Ollama is reached
   through `host.docker.internal` by default; with `LLM_PROVIDER=gemini` the container reads
   `GEMINI_API_KEY` from `.env` and calls the Gemini API over outbound HTTPS.

In both topologies the browser sees a single origin (`http://localhost:5173`), matching the
CSRF/CORS model. See `docs/operations.md` for setup and `docs/security.md` for hardening.

## 12. Deliberate MVP limitations

* Rate limiting is in-process and assumes a single uvicorn worker; use a shared store (e.g.
  Redis) before horizontally scaling.
* Two LLM providers are implemented: local Ollama (default) and the Google Gemini API. The
  provider interface keeps both narrow and testable; every model output remains untrusted
  regardless of provider. Enabling Gemini sends prompts, tool catalogs and tool results to
  Google's API, so review data handling and API-key quotas before using it with sensitive data.
* No access-token revocation list: JWTs are short-lived (30 min by default) and every request
  re-reads `users.is_active` and `role` from the database, so deactivation/role changes take
  effect immediately.
* No password reset/self-service profile editing, refresh tokens, streaming responses or
  multi-worker LangGraph coordination.
* The nginx frontend container and Docker images were authored but could not be built in the
  delivery environment because Docker is not installed there.
