# AEGENTIX Feature Inventory

**QA baseline:** local commit `c263d9a` on `main` (working tree at QA start contained only untracked `docs/testing/`). No production code or dependency was changed during this QA cycle.

**Status legend:** `IMPLEMENTED / VERIFIED`, `IMPLEMENTED / PARTIAL`, `IMPLEMENTED / NOT VERIFIED HERE`, `NOT IMPLEMENTED`.

## 1. Platform summary

| Area | Feature | Status | Evidence / notes |
|---|---|---|---|
| Authentication | Register (public, always creates VIEWER), login by username or email, `/auth/me`, logout | IMPLEMENTED / VERIFIED | Backend 204-test suite + `live_api_qa.json` (AUTH-01..08), live browser UI-01/09/11 |
| Session transport | HS256 JWT in HttpOnly cookie (`aegentix_access_token`) plus readable double-submit CSRF cookie (`aegentix_csrf_token`); Bearer token accepted for API clients | IMPLEMENTED / VERIFIED | `live_api_qa.json` AUTH-06/07; UI-01 confirmed no tokens in Web Storage |
| Session termination | Logout clears cookies; JWT remains valid until expiry (30 min default); role/is_active re-read on every request | IMPLEMENTED / PARTIAL (documented limitation) | AUTH-09 `NOT IMPLEMENTED`; `docs/architecture.md` §12, `docs/security.md` §13 |
| Password security | Argon2id hashing via `pwdlib`; generic login failure; hashes never returned | IMPLEMENTED / VERIFIED | DB check SEC-02 (all 4 QA users Argon2id); backend tests |
| RBAC | Fixed role matrix VIEWER / OPERATOR / ADMIN; backend-enforced on every route | IMPLEMENTED / VERIFIED | `permissions.py`; live RBAC-01..08; UI-11/12/13/17/19/20; backend unit/integration/security tests |
| Ownership isolation | Records, sessions, executions scoped to `user_id`; no ADMIN bypass | IMPLEMENTED / VERIFIED | Backend ownership tests + live `verify_approval.py` IDOR checks; UI access denied routes |
| CSRF / Origin | Cookie-authenticated unsafe requests require allowed `Origin` and matching `X-CSRF-Token`; Bearer requests exempt | IMPLEMENTED / VERIFIED | Middleware `csrf_protection_middleware`; AUTH-08, backend CSRF tests |
| CORS / headers | Explicit origin allowlist, credentials enabled; `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `CORP`; `Cache-Control: no-store` on `/auth/*` | IMPLEMENTED / VERIFIED | API-04, API-05; nginx adds CSP for production bundle |
| Input limits | Pydantic schemas, 4,000-char chat cap, 1 MB `Content-Length` body cap, record field caps | IMPLEMENTED / PARTIAL | API-02/06; chunked/headerless body cap gap documented as BUG-06 |
| Rate limiting | Sliding-window in-memory limiter: auth 20/min/IP, agent 30/min/user, approvals 30/min/user, tool/user admin 120/min | IMPLEMENTED / PARTIAL (single worker) | AUTH-10 returned 429 + Retry-After on attempt 11; documented single-worker limitation |
| Prompt-injection guard | NFKC/zero-width normalization + heuristic regex blocklist before LLM | IMPLEMENTED / VERIFIED | 32 guardrail unit tests + integration tests (`test_prompt_injection_is_blocked_before_llm`) |
| Input validation | Empty/control/oversized/type-invalid requests rejected before agent or LLM | IMPLEMENTED / VERIFIED | Backend guardrail tests + live API-06 + extra live probe |
| Policy engine | Deterministic role/permission + tool registry (enabled, risk) + strict Pydantic argument validation + action classification | IMPLEMENTED / VERIFIED | 34 policy unit tests, 25 agent integration tests, live LLM-01..08 |
| Agent orchestration | LangGraph state machine with interrupts, bounded iterations (6), recovery turns, PostgreSQL checkpointer (SQLite fallback) | IMPLEMENTED / VERIFIED | Backend `test_agent.py`/`test_approvals.py` + live pending→restart→approve resume |
| LLM provider | Local Ollama via `langchain-ollama` (`qwen3:4b`, thinking disabled, JSON output schema, timeout 300 s idle); test provider `FakeLLMProvider` | IMPLEMENTED / VERIFIED | 9 provider unit tests; live Qwen runs (8 prompts) evidence `live_agent_qa.json`; UI live chat |
| Tool registry | 6 tools with schemas, permissions, risk levels, enabled flag; ADMIN-only toggle; metadata immutable | IMPLEMENTED / VERIFIED | DB-09; RBAC-07; UI-03/12/20 |
| Tools | `search_records`, `get_record_details`, `search_knowledge` (LOW, auto); `create_record`, `update_record` (MEDIUM, policy-controlled); `delete_record` (HIGH, disabled by default, always approval-gated) | IMPLEMENTED / VERIFIED | 204 backend tests + live Qwen tool calls + approval execution; soft delete via `deleted_at` |
| Tool execution security | Independent execution-time reauthorization, savepoint rollback, unique idempotency key, structured results, audit events | IMPLEMENTED / VERIFIED | Executor code + concurrent/payload-tamper/ownership tests + live HITL evidence |
| Tool timeout | `TOOL_TIMEOUT_SECONDS` setting exists/exposed in settings API but is **not enforced** anywhere | IMPLEMENTED / PARTIAL (defect) | DEF-01 / BUG-01 (MEDIUM) |
| Tool result validation | Only verifies result is a `dict`; no per-tool schema validation | IMPLEMENTED / PARTIAL (defect) | DEF-02 / BUG-02 (LOW) |
| Human approval | Pending queue excludes own requests; review decision bound to exact canonical payload + SHA-256; reject/expire never execute; self-approval blocked; reviewer/requester revalidated at execution; approval survives restart; executes at most once | IMPLEMENTED / VERIFIED | 15 approval tests + live pending→restart→UI approve→verify + duplicate 409; expiry/rejection/tamper covered by tests |
| Approval UI | Queue + sealed dossier with payload, hash, risk, requester, expiry; confirmation dialog; decision outcome | IMPLEMENTED / VERIFIED | Existing mocked e2e + live UI-07; screenshots in evidence |
| Audit logging | Append-only `audit_logs` enforced by DB triggers (UPDATE/DELETE/TRUNCATE blocked); auth, policy, approval, tool, admin events; recursive key redaction + credential-shape redaction | IMPLEMENTED / VERIFIED (one LOW defect) | 5 audit integrity tests + AUDIT-01/02/03 + DB-07 + live approval trail; rejection writes duplicate terminal `agent_execution_rejected` event (BUG-11) |
| Audit read API | ADMIN-only paginated/filterable `/audit-logs` and `/audit-logs/{execution_id}` | IMPLEMENTED / VERIFIED | RBAC-02; UI-05; backend tests |
| Dashboard | Role-scoped metrics (own executions, completed, awaiting approval, blocked/failed, knowledge, pending review) | IMPLEMENTED / VERIFIED | UI-02, backend dashboard tests |
| Settings | Authenticated public settings view (non-secret runtime values, rate limits, features); health public | IMPLEMENTED / VERIFIED | UI-08, API-04, settings tests |
| Frontend auth UX | Login/Register pages, redirect-after-login sanitization, in-memory CSRF fallback, HttpOnly cookie session | IMPLEMENTED / VERIFIED | 79 Vitest tests, 28 mocked Playwright tests, live UI flows |
| Frontend console pages | `/login`, `/register`, `/` Dashboard, `/agent` Agent Chat, `/approvals`, `/tools`, `/executions`, `/executions/:id`, `/audit`, `/users`, `/settings`, `*` NotFound | IMPLEMENTED / VERIFIED | `frontend/src/App.tsx`; live UI checks; route guards show explicit access-denied screens |
| Frontend theming/responsive | Light/dark theme persisted; sidebar + mobile navigation drawer; responsive layouts | IMPLEMENTED / VERIFIED | UI-08 theme persistence, UI-16..20 mobile 390px viewport |
| Frontend safety | No token storage in localStorage/sessionStorage; reports rendered without raw HTML (`dangerouslySetInnerHTML` absent); role-only presentation filter with backend authority | IMPLEMENTED / VERIFIED | UI-01; source grep; existing e2e |
| Database | PostgreSQL 17.6, Alembic migrations `0001_initial`, `0002_audit_append_only`; 11 FKs; unique username/email/tool_name/idempotency; timestamptz | IMPLEMENTED / VERIFIED | DB-01..10 evidence |
| Seed & CLI | Base seed (6 tools, 6 knowledge articles, delete disabled), `create-admin`, demo seed, idempotency, production refusal | IMPLEMENTED / VERIFIED | 5 seed tests; QA DB seeded 6 knowledge/6 tools; dev DB snapshot preserved |
| Native dev workflow | Vite 5173 proxy -> FastAPI 8000 -> PostgreSQL 55432 + local Ollama 11434 | IMPLEMENTED / VERIFIED | Live UI/API/agent runs |
| Docker/Compose | Multi-stage frontend Dockerfile -> nginx 1.27; non-root backend Python 3.14-slim; Compose with healthchecks/volume/env | IMPLEMENTED / NOT VERIFIED HERE | Docker unavailable; static review only; see `DEP` cases and `docs/operations.md` §5 |
| Scripts | `dev`, `seed`, `seed-demo`, `test-backend`, `test-e2e` (.ps1/.sh) | IMPLEMENTED / STATICALLY REVIEWED | Present in `scripts/`; used native commands for QA |
| Documentation | README, architecture, API, security, operations docs | IMPLEMENTED / VERIFIED | Present and consistent with tested behavior; minor doc gaps noted in reports |

## 2. Policy classification (actual implementation)

| Action | VIEWER | OPERATOR | ADMIN | Execution path |
|---|---|---|---|---|
| `search_records` (own) | Allowed | Allowed | Allowed | Automatic |
| `get_record_details` (own) | Allowed | Allowed | Allowed | Automatic; not-found handled safely |
| `search_knowledge` | Allowed | Allowed | Allowed | Automatic |
| `create_record` (own) | Denied | Allowed | Allowed | Policy-controlled, no approval |
| `update_record` (own) | Denied | Allowed | Allowed | Policy/permission checked, no approval |
| `delete_record` (own) | Denied | Allowed only if tool enabled + approval | Allowed only if tool enabled + approval | Pauses for human approval (HIGH); disabled by default |
| Bulk/unknown/critical tools | Denied | Denied | Denied | No bulk tools registered; critical risk blocked |

**Note:** The implementation is stricter than the high-level matrix in AGENTS.md in two places: `VIEWER` cannot create records, and `ADMIN` does not bypass record ownership. Reviewers are ADMIN/OPERATOR but can never review their own request.

## 3. API surface (23 routes)

- Auth: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`
- Agent: `POST /agent/chat`, `GET /agent/executions`, `GET /agent/executions/{id}`, `GET /agent/sessions`, `GET /agent/sessions/{id}`
- Tools: `GET /tools`, `GET /tools/{id}`, `PATCH /tools/{id}` (ADMIN)
- Approvals: `GET /approvals/pending`, `GET /approvals/{id}`, `POST /approvals/{id}/approve`, `POST /approvals/{id}/reject`
- Users: `GET /users`, `PATCH /users/{id}` (ADMIN)
- Audit: `GET /audit-logs`, `GET /audit-logs/{execution_id}` (ADMIN)
- Dashboard: `GET /dashboard/summary`
- Settings: `GET /settings`
- Health: `GET /health`

## 4. Deliberate gaps / out of scope

- No access-token revocation/refresh, MFA, password reset, or self-service profile editing.
- No dedicated frontend pages for record or knowledge management; records are managed through agent tools and executions.
- Rate limits and runtime locks are single-process; multi-worker needs Redis/shared coordination.
- `TOOL_TIMEOUT_SECONDS` advertised but not enforced; no per-tool async worker isolation.
- Docker images/Compose stack are static-reviewed only (Docker not installed in this environment).
- No streaming responses; long CPU-only model turns hold the HTTP request open (97.9–393.8 s per live turn on this CPU-only host).
- Soft delete only; no physical purge/GDPR workflow.
- Duplicate identical state-changing tool calls within one execution are not deduped across iterations (`BUG-09`), and interrupted `RUNNING` executions are not reconciled on startup (`BUG-10`).
- Frontend runtime dependency tree currently carries upstream advisories via `react-router-dom` 6.30.1 (`BUG-05`); dev/test toolchain carries additional non-runtime advisories (`BUG-12`).
- Knowledge search uses strict query matching against seeded articles; the live model's narrow query returned 0 results for related content (quality observation OBS-01 in `AI_AGENT_EVALUATION_REPORT.md`).
