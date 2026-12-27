# AEGENTIX Operations Guide

How to configure, run, test, and operate AEGENTIX locally (native processes or Docker
Compose), plus troubleshooting and a production-readiness checklist.

## 1. Prerequisites

| Component | Version used for verification | Notes |
|---|---|---|
| Python | 3.14.2 (requires ≥ 3.11) | Backend runtime and tests |
| Node.js / npm | 24.12.0 / 11.6.2 (Node ≥ 20) | Frontend build and tests |
| PostgreSQL | 17.6 (≥ 14) | Main database and (by default) LangGraph checkpoints |
| Ollama | 0.40.19 with `qwen3:4b` | Optional local LLM provider (default); not needed for tests |
| Google Gemini API | optional | Alternative cloud LLM provider; requires `GEMINI_API_KEY` and outbound HTTPS |
| Git Bash (Windows) | optional | To run `scripts/*.sh` |
| Docker | not installed in the verification environment | Compose files are provided but not executed there |

The default local setup and the backend test suite require no paid API. Using Gemini is
optional and any Google API charges are the operator's responsibility.

## 2. Configuration

Copy `.env.example` to `.env` at the repository root and set real values. The backend loads
`.env` from `backend/.env` or `../.env` (the root). Docker Compose reads the root `.env`.

| Variable | Default | Description |
|---|---|---|
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_PORT` | `aegentix` / `aegentix` / – / `5432` | Used by Docker Compose `db` and the in-container backend URL |
| `DATABASE_URL` | `postgresql+psycopg://aegentix:change-me@localhost:5432/aegentix` | SQLAlchemy URL (native development) |
| `MIGRATION_DATABASE_URL` | empty (falls back to `DATABASE_URL`) | Optional separate role/URL for Alembic |
| `JWT_SECRET_KEY` | – (**required**, ≥ 32 chars) | Signs access tokens; generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `JWT_ALGORITHM` | `HS256` | `HS256`/`HS384`/`HS512` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `30` | JWT/cookie lifetime (5–240) |
| `COOKIE_SECURE` | `false` | Force `Secure` cookies (also true in `ENVIRONMENT=production`) |
| `COOKIE_SAMESITE` | `strict` | `strict`/`lax`/`none` |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Exact allowed origins; also used for the CSRF `Origin` check |
| `ENVIRONMENT` | `development` | `development`/`test`/`production`; production hides `/docs` and forces secure cookies |
| `LOG_LEVEL` | `INFO` | Root log level |
| `LLM_PROVIDER` | `ollama` | `ollama` (local default) or `gemini` (Google Gemini API) |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Compose default for the backend is `http://host.docker.internal:11434` |
| `OLLAMA_MODEL` | `qwen3:4b` | Pull with `ollama pull qwen3:4b`; used when `LLM_PROVIDER=ollama` |
| `GEMINI_API_KEY` | — | Required when `LLM_PROVIDER=gemini`; backend-only secret, never commit or expose to the frontend |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Used when `LLM_PROVIDER=gemini`; `gemini-3.5-flash` is available for harder reasoning (slower) |
| `LLM_TIMEOUT_SECONDS` | `300` | Request timeout per model call (Ollama idle timeout between streamed chunks; Gemini API request timeout) |
| `LLM_REASONING` | `false` | Ollama thinking mode (ignored by Gemini). Disabled by default for reliable structured decisions and faster turns; non-thinking models such as `llama3.2:3b` require `false` |
| `LLM_TEMPERATURE` / `LLM_MAX_TOKENS` | `0.0` / `4096` | Deterministic, bounded generation (the budget includes thinking tokens when Ollama reasoning is enabled; some Gemini models use fixed sampling and ignore temperature) |
| `APPROVAL_TTL_MINUTES` | `30` | Approval validity window (1–1440) |
| `AGENT_MAX_ITERATIONS` | `6` | Max LLM/tool loop iterations (1–20) |
| `TOOL_TIMEOUT_SECONDS` | `10` | Tool execution timeout setting |
| `CHAT_REQUEST_MAX_CHARS` | `4000` | Max chat message length (100–20000) |
| `RECORD_TITLE_MAX` / `RECORD_CONTENT_MAX` / `RECORD_CATEGORY_MAX` | `200` / `20000` / `100` | Runtime record bounds |
| `CHECKPOINT_BACKEND` | `auto` | `auto` → PostgreSQL for postgres URLs, else SQLite (`checkpoint_sqlite_path` default `backend/data/checkpoints.sqlite3`) |
| `RATE_LIMIT_ENABLED` | `true` | Master switch for the in-memory limiter |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Sliding window |
| `RATE_LIMIT_AUTH_PER_MINUTE` | `20` | Per client IP (login/register) |
| `RATE_LIMIT_AGENT_PER_MINUTE` | `30` | Per user (chat) |
| `RATE_LIMIT_APPROVALS_PER_MINUTE` | `30` | Per user (approve/reject) |
| `RATE_LIMIT_DEFAULT_PER_MINUTE` | `120` | Per user (admin mutations) |
| `SEED_ON_STARTUP` | `true` | Idempotent seeding of tools + knowledge on app startup |
| `AUTO_SETUP_CHECKPOINTER` | `true` | Create checkpoint tables on startup / first use |

Optional low-level settings not in `.env.example`: `DB_ECHO`, `COOKIE_NAME`,
`CSRF_COOKIE_NAME`, `CSRF_HEADER_NAME`, `CHECKPOINT_SQLITE_PATH`, `SQLITE_TESTING`.

**Never commit `.env`.** `.gitignore` excludes it and all `.env.*` except `.env.example`.

## 3. Native local development

### 3.1 Database setup

Create a database and a role (or use a superuser for local dev):

```sql
CREATE ROLE aegentix LOGIN PASSWORD 'choose-a-local-password';
CREATE DATABASE aegentix OWNER aegentix;
```

Set `DATABASE_URL=postgresql+psycopg://aegentix:<password>@localhost:5432/aegentix` in `.env`.

> **Least-privilege production option:** create a dedicated migration role that owns the
> schema, and an application role `aegentix_app` with only `SELECT, INSERT, UPDATE, DELETE` on
> application tables (`SELECT, INSERT` on `audit_logs`). Migration `0002_audit_append_only`
> detects an existing `aegentix_app` role and reduces its `audit_logs` privileges accordingly.
> Run Alembic with the owner role via `MIGRATION_DATABASE_URL`; the app runs with
> `DATABASE_URL` for `aegentix_app`.

### 3.2 Backend install (PowerShell, from the repository root)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
cd ..
```

On Linux/macOS use `python3 -m venv .venv`, `.venv/bin/python -m pip install -r requirements-dev.txt`.

### 3.3 Migrate, seed, create the first administrator

```powershell
.\scripts\seed.ps1           # alembic upgrade head + python -m app.cli seed

cd backend
.\.venv\Scripts\python.exe -m app.cli create-admin --username admin --email admin@example.com
# interactive hidden password prompt (or pipe one line with --password-stdin)
```

Bash equivalents: `./scripts/seed.sh`, then the same `python -m app.cli create-admin ...`.
Public `/auth/register` only creates `VIEWER` accounts; role changes happen in the Users page
or by another admin.

#### Optional mock data for local testing

After the normal seed, create opt-in demo accounts, sample records and five extra knowledge
articles for UI and agent testing:

```powershell
.\scripts\seed-demo.ps1      # prompts for one shared demo password (hidden input)
# non-interactive: cd backend; .\.venv\Scripts\python.exe -m app.cli seed-demo --password-stdin
```

Bash: `./scripts/seed-demo.sh` (or `./.venv/bin/python -m app.cli seed-demo` from `backend/`).

| Demo account | Role | Owned mock records |
|---|---|---|
| `demo_admin` | `ADMIN` | Platform Release Notes - v0.1 (Engineering), Access Review - Q4 (Security), Vendor Renewal Notes (Procurement) |
| `demo_operator` | `OPERATOR` | Quarterly Notes (Planning), Customer Onboarding Checklist (Operations), Weekly Status Report - Week 51 (Reports), Launch Announcement Draft (Marketing) |
| `demo_viewer` | `VIEWER` | Team Offsite Agenda (Meetings), Reading List (Personal), Expense Policy Summary (Finance) |

The seed adds 5 knowledge articles (11 total with the platform seed): `Leave and attendance
policy`, `Travel and expense guidelines`, `Remote work and equipment`, `Security incident
reporting` and `New hire onboarding checklist`. Rules:

- **Local only:** refuses to run when `ENVIRONMENT=production`.
- **No stored password:** one shared password is supplied at runtime for the three demo
  accounts, validated with the registration rules (12-128 characters, not blank, no surrounding
  whitespace), hashed per account with Argon2id, and never hardcoded, printed or written to audit
  details. Do not reuse a real password.
- **Idempotent and non-destructive:** existing demo usernames are skipped without changing their
  password, role or active status; records are matched by `(owner, title)` across active and
  soft-deleted rows, so reruns never duplicate a record or restore a deleted one; articles are
  matched by title. Existing `admin`/other users and data are untouched. If a demo email address
  already belongs to another username, nothing is written and the command exits with code 2.
- **Auditable:** each newly created demo user writes a `user_registered` audit event with
  `provisioned_by: demo_seed` in `event_details`. No fake executions or approvals are seeded.
- **No security bypass:** demo users and records are ordinary rows subject to the same RBAC,
  ownership, policy engine, approvals and audit rules; `delete_record` stays disabled by default.

### 3.4 LLM provider: Google Gemini API or local Ollama

Choose one provider in `.env`; the provider is selected at backend startup.

#### Option A — Google Gemini API (fast, requires internet and API key)

```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your-key-from-google-ai-studio
GEMINI_MODEL=gemini-3.5-flash-lite
```

- Create the key in Google AI Studio and put it only in the git-ignored root `.env`. Never paste
  it into frontend code, `VITE_*` variables, tickets, logs or chat. `/settings` exposes only the
  provider and model name, never the key.
- When Gemini is selected, user requests, the tool catalog and tool results are sent to
  Google's API. Use this provider only for data approved for that destination.
- `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite` (low-latency, suitable for the structured
  tool/final decisions). `gemini-3.5-flash` performs better on harder reasoning but is much
  slower per turn; model availability depends on the Google account.
- If `LLM_PROVIDER=gemini` and `GEMINI_API_KEY` is missing/blank, startup fails with a clear
  validation error (`GEMINI_API_KEY is required when LLM_PROVIDER=gemini`).
- The backend maps Gemini auth, quota, timeout and network failures to `LLM_UNAVAILABLE`
  (safe message, no action taken). Retries are bounded (`max_retries=2`).

#### Option B — local Ollama (default template, no paid API)

```powershell
ollama serve                  # if not already running
ollama pull qwen3:4b          # default model (~2.5 GB)
```

Set `LLM_PROVIDER=ollama` in `.env`. Without a reachable provider the backend still starts and
health-checks fine; chat requests fail cleanly with `LLM_UNAVAILABLE` ("The AI model is currently
unavailable"). Tests never need Ollama or Gemini.

**Model choice and speed.** The default Ollama model `qwen3:4b` runs with thinking disabled
(`LLM_REASONING=false`) so the token budget produces the JSON decision instead of hidden
reasoning. With thinking enabled (`LLM_REASONING=true`), CPU-only live turns previously took
**about 8 and 17 minutes**, and with the old 2,048-token budget the model could exhaust the
whole budget reasoning without emitting usable JSON (`LLM_INVALID_OUTPUT` after the fix).
A multi-step task needs one model turn per tool iteration. `LLM_TIMEOUT_SECONDS` is the HTTP
idle timeout between streamed chunks, not a total wall-clock cap; total generation is bounded
by `LLM_MAX_TOKENS` (default 4096, including thinking tokens when enabled). If you use the
nginx container, the shipped proxy timeouts are 1800 s to accommodate slow CPU turns.
Measured options:

| `OLLAMA_MODEL` | `LLM_REASONING` | Notes |
|---|---|---|
| `qwen3:4b` (default) | `false` | Recommended: reliable structured tool/final decisions; live CPU-only latency is recorded in §4.3; much faster on a GPU |
| `qwen3:4b` | `true` | Extra hidden reasoning. On CPU this can take many minutes and may exhaust `LLM_MAX_TOKENS` before the JSON answer; raise the budget only if you need this |
| `llama3.2:3b` | `false` | Non-thinking and fast, but weaker at strict tool/response routing; acceptable for demos |
| custom non-thinking Qwen3 build (e.g. stripping the thinking block from the template) | `false` | Fast (~20 s/turn on CPU) but requires `ollama create`; not the default because it is not a standard pull |

For any model that does not support thinking, `LLM_REASONING=true` makes Ollama reject the
request with HTTP 400 (`does not support thinking`), surfaced to the user as `LLM_UNAVAILABLE`.

### 3.5 Run

```powershell
.\scripts\dev.ps1             # backend uvicorn --reload on 127.0.0.1:8000 + Vite on localhost:5173
```

Manual:

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.asgi:app --host 127.0.0.1 --port 8000 --reload
# second terminal
cd frontend
npm run dev                   # http://localhost:5173, /api proxied to 127.0.0.1:8000
```

Open `http://localhost:5173`. The API is also reachable directly at
`http://127.0.0.1:8000/api/v1` (docs at `/docs` outside production). Always use
`http://localhost:5173` (or `127.0.0.1:5173`) for cookie sessions so `Origin` matches
`CORS_ORIGINS`.

### 3.6 CLI commands

Run from `backend/` with the virtual environment:

| Command | Purpose |
|---|---|
| `python -m app.cli seed` | Idempotently insert missing tools and 6 shared knowledge articles; never overwrites an admin's tool enable/disable toggle |
| `python -m app.cli seed-demo` | Local-only opt-in mock data: 3 role-based demo users, 10 owned records and 5 extra knowledge articles; prompts for a shared password (`--password-stdin` for pipes; `--password` discouraged, but only `seed-demo` accepts it); refuses `ENVIRONMENT=production`; idempotent and never overwrites existing users or data |
| `python -m app.cli create-admin --username U --email E` | Provision an ADMIN (prompts for password; `--password-stdin` for pipes; `--password` discouraged) |
| `python -m app.cli expire-approvals` | Expire overdue pending/approved requests, set their executions to `EXPIRED`, and write audit events. Also happens lazily on approval endpoints; schedule if you need prompt expiry without traffic |

## 4. Tests

### 4.1 Backend

The suite requires PostgreSQL and a dedicated test database. Default URL:
`postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test` (portable cluster used during
development). Override with `AEGENTIX_TEST_DATABASE_URL`; the URL must point to PostgreSQL and
the role must be able to bypass audit triggers during fixture cleanup (a superuser is).

```sql
CREATE DATABASE aegentix_test;
```

```powershell
.\scripts\test-backend.ps1                 # ruff check app tests + full pytest suite
.\scripts\test-backend.ps1 -NoLint tests\unit tests\security -q
.\scripts\test-backend.ps1 tests\integration\test_approvals.py -q
```

```bash
./scripts/test-backend.sh                  # bash equivalent
./scripts/test-backend.sh --no-lint tests/unit -q
```

Direct: `cd backend; .\.venv\Scripts\python.exe -m pytest -q` and
`.\.venv\Scripts\ruff.exe check app tests`.

Verified result at hand-off: **204 passed** in 125 s (unit, integration, security) and Ruff clean.
Fixtures run `alembic upgrade head` once per session, then truncate/reseed tables before every
test (`db`, `client`, `make_client`, `user_factory`, `runtime`, `fake_llm` fixtures). Tests use
`FakeLLMProvider` and never call Ollama or any network service.

### 4.2 Frontend

```powershell
cd frontend
npm install
npm run lint
npm run test            # Vitest + React Testing Library
npm run build           # tsc -b && vite build
npx playwright install chromium
npm run test:e2e        # Playwright, API mocked with page.route (no backend required)
```

Or from the root: `.\scripts\test-e2e.ps1` / `./scripts/test-e2e.sh`.

Verified result at hand-off: `npm run format:check`, `npm run typecheck`, `npm run test`
(14 files / 79 tests), `npm run test:e2e` (28 Playwright Chromium tests) and `npm run build`
all pass; `npm run lint` reports 0 errors and 8 `react-refresh/only-export-components`
warnings. See `frontend/README.md` for the page map and test coverage.

### 4.3 Live local smoke (executed)

Performed against the native stack on Windows: local PostgreSQL 17.6, FastAPI
(`uvicorn app.asgi:app` on `127.0.0.1:8000`), Vite dev server on `http://localhost:5173`,
and real Ollama `qwen3:4b`.

- Admin cookie login, `/auth/me` (cookie auth), `/health`, dashboard summary, settings
  (`qwen3:4b`, 300 s, PostgreSQL checkpointer), users, tools and audit endpoints responded
  as documented. Browser smoke covered dashboard, tools, users, executions/detail, audit,
  settings, theme persistence and logout; no tokens were written to Web Storage (only the
  readable CSRF cookie), and the 401 responses during unauthenticated/after-logout checks
  were the only console errors.
- Public registration of `live.operator` created a `VIEWER`; an ADMIN promoted the account
  to `OPERATOR` and temporarily enabled `delete_record`.
- Operator agent chat 1 (execution #4): `search_knowledge` executed and returned the
  knowledge-base answer about human approval; the execution completed after 476.7 s of
  CPU-only Qwen3 thinking.
- Operator agent chat 2 (execution #5, ~17 min thinking turn): the agent proposed
  `delete_record` for the operator's fixture record; the backend parked the workflow as
  `PENDING_APPROVAL` with approval #1 bound to `{delete_record, {"record_id": 1}}` and its
  SHA-256 hash. Nothing was deleted while pending.
- The ADMIN approved approval #1 in the Approvals UI after the confirmation dialog. The
  workflow resumed, revalidated and soft-deleted the record exactly once (execution
  `COMPLETED`, one `EXECUTED` tool row, one approval decision). A second approve call
  returned `409 APPROVAL_ALREADY_EXECUTED`; self-approval by the requester was refused with
  `403`; operator calls to admin endpoints returned `403`; an anonymous execution read
  returned `401`.
- Audit logs for execution #5 contained `agent_execution_started`, `policy_decision`,
  `approval_requested`, `approval_approved`, `tool_invoked`, `tool_executed`,
  `sensitive_operation_executed` and `agent_execution_completed`. `delete_record` was
  restored to disabled afterwards and the pending queue was empty. The local test data
  lives only in the gitignored development database.

#### LLM failure fix verification (executed)

The UI previously reported `LLM_UNAVAILABLE` for an email-draft request. The model had actually
exhausted the old 2,048-token budget on hidden Qwen3 reasoning and returned empty content, which
parsed as invalid JSON and was incorrectly mapped to `LLM_UNAVAILABLE`. After changing the
default to `LLM_REASONING=false` with `LLM_MAX_TOKENS=4096`, mapping parse/schema failures to
`LLM_INVALID_OUTPUT`, adding explicit unsupported-request guidance and a dynamic tool-result
stop rule for small non-thinking models:

- Execution #12 (the exact email-draft request, CPU-only `qwen3:4b`): `COMPLETED` in 336 s
  with no tool executions. Response: *"I can't send emails from AEGENTIX, so nothing was sent.
  Here is a draft you can send yourself: ..."* Audit: `agent_execution_started`,
  `agent_execution_completed`. An earlier warm-cache run of the same request (execution #10)
  completed in 108 s.
- Execution #14 (knowledge-base question): `COMPLETED` in 145 s for two model turns when the
  prompt prefix was warm, with exactly one `search_knowledge` tool execution followed by a final
  answer grounded in its result. Before the dynamic tool-result stop rule, repeated identical
  search calls looped until interrupted during verification.
- These CPU timings vary with model load and prompt cache (108-336 s observed for the draft
  request); a GPU is much faster.

#### Agent tool-schema and failure-recovery verification (executed)

The UI previously showed `BLOCKED` / `INVALID_TOOL_ARGUMENTS` for `"Show all my records."` (the
model proposed `search_records` with `limit: 100`, above the schema maximum of 20) and
`FAILED` / `RECORD_NOT_FOUND` for `"Show details of record ID 101"` (an absent record). After
exposing schema bounds/defaults in the model tool catalog, tightening the prompt, and adding
one bounded recovery turn for `INVALID_TOOL_ARGUMENTS` and for non-approval `RECORD_NOT_FOUND` /
`VALIDATION_ERROR` failures, the same admin account was verified live against the restarted
native stack (PostgreSQL 17.6, FastAPI on `127.0.0.1:8000`, Vite proxy `http://localhost:5173`,
real Ollama `qwen3:4b`, defaults `LLM_REASONING=false`, `LLM_MAX_TOKENS=4096`):

- `"Show all my records."` (execution #20): `COMPLETED` in 249.5 s, `error_code=null`, response
  *"Here are your active records: - ID 2: AI Agent Security (Cybersecurity) ..."*. Exactly one
  `search_records` tool row (`EXECUTED`, `{"query": null, "category": null, "limit": 20}`); audit
  events: `agent_execution_started`, `policy_decision` (`ALLOW` / `POLICY_ALLOWED`),
  `tool_invoked`, `tool_executed`, `agent_execution_completed`. The model used the documented
  constraints on its first proposal, so no recovery turn was needed.
- `"Show details of record ID 101"` (execution #21): `COMPLETED` in 149.1 s, `error_code=null`,
  response *"No active record with ID 101 was found in your records."*. Exactly one
  `get_record_details` tool row (`FAILED`, `{"record_id": 101}`, `RECORD_NOT_FOUND`, `result=null`);
  audit events: `agent_execution_started`, `policy_decision` (`ALLOW`), `tool_invoked`,
  `tool_execution_failed` (`RECORD_NOT_FOUND`), `agent_execution_completed`. The bounded recovery
  turn let the model explain the failed lookup instead of the execution ending `FAILED`.
- Afterwards the local DB was unchanged for data: active records remained admin=1, demo_admin=3,
  demo_operator=4, demo_viewer=3, live.operator=0; pending approvals=0; running executions=0;
  `delete_record` remained disabled and the other five tools enabled.
- Recovery budget, audit, ownership and approval safety are covered without Ollama by
  `tests/unit/test_agent_prompts.py`, `tests/integration/test_agent.py`,
  `tests/integration/test_approvals.py` and `tests/security/test_access_control.py`.

#### Mock data seed verification (executed)

- Ran `python -m app.cli seed-demo --password-stdin` against the local development database
  (environment `development`) with a runtime-supplied password: **3 users, 10 records and 5
  knowledge articles created**; knowledge total became 11 and 3 `user_registered` audit rows
  carried `provisioned_by: demo_seed`.
- All three demo accounts (`demo_admin`, `demo_operator`, `demo_viewer`) signed in through the
  Vite proxy (`http://localhost:5173/api/v1`); `/dashboard/summary` reported own-record counts of
  3 / 4 / 3 respectively, 11 knowledge articles and 5 of 6 tools enabled. Existing `admin` and
  `live.operator` accounts and their records were untouched.
- A second run reported **0 created** and skipped 3 users, 10 records and 5 articles; counts
  stayed at 3 demo users, 10 demo records, 11 knowledge articles and 3 demo audit rows. The
  `scripts/seed-demo.ps1` wrapper passed `--help` through and exited 0.
- Backend tests cover seeded roles/ownership, login with the seeded password, audit details
  without password leakage, idempotency (changed role/password preserved, soft-deleted record not
  restored or duplicated), invalid-password rollback, stdin CLI seeding and production refusal.

## 5. Docker Compose (authored, not execution-verified here)

Docker was not installed in the environment where this MVP was finished, so treat the compose
stack as **reviewed configuration that still needs a first `docker compose up --build` run on a
machine with Docker**.

```bash
cp .env.example .env        # set real POSTGRES_PASSWORD, JWT_SECRET_KEY, etc.
docker compose up --build -d
docker compose ps
```

Topology:

* `db` — `postgres:17-alpine`, named volume `aegentix_postgres_data`, bound to `127.0.0.1`.
* `backend` — `backend/Dockerfile` (non-root user, runtime requirements only). Command:
  `alembic upgrade head && exec uvicorn app.asgi:app --host 0.0.0.0 --port 8000`. The DB URL
  is rewritten inside the container to `psycopg://…@db:5432/…`; `OLLAMA_BASE_URL` defaults to
  `http://host.docker.internal:11434` via `extra_hosts`.
* `frontend` — `frontend/Dockerfile` (multi-stage Node build → nginx 1.27 alpine) serving the
  SPA on `http://localhost:5173`, with `/api/` proxied to `backend:8000` (same-origin cookies).

After the first start create an administrator:

```bash
docker compose exec backend python -m app.cli create-admin --username admin --email admin@example.com
```

Useful commands: `docker compose logs -f backend`, `docker compose exec backend python -m app.cli seed`,
`docker compose down` (keeps the volume) / `docker compose down -v` (deletes data).

## 6. Configuration of the frontend build

`frontend/` is a static Vite build. The API base is relative (`/api/v1`), so the same build
works behind the Vite dev proxy (native) and behind nginx (Docker). No secrets are compiled
into the bundle; the access token is stored only in an HttpOnly cookie.

## 7. Routine operations

| Task | How |
|---|---|
| Health check | `GET /api/v1/health` → `200 {"status":"ok",...}` when DB reachable; `503` otherwise. Container images use this for `HEALTHCHECK` / compose health checks |
| Schema migrations | `alembic upgrade head` (scripts call it); create new revisions with `alembic revision --autogenerate -m "..."` |
| Seed data | Startup (`SEED_ON_STARTUP=true`) and `scripts/seed.*` / `python -m app.cli seed`; idempotent |
| Mock data (local only) | `scripts/seed-demo.*` / `python -m app.cli seed-demo`; opt-in, idempotent, refuses `ENVIRONMENT=production`, existing users/data never overwritten |
| Expire overdue approvals | Lazy on approval endpoints + `python -m app.cli expire-approvals` (cron/Task Scheduler every few minutes if needed) |
| Backup | `pg_dump` the database (includes records, executions, approvals, audit and LangGraph checkpoints when using the PostgreSQL checkpointer) |
| Restore | Restore into an empty database, run `alembic upgrade head`, then start the backend |
| Logs | stdout/stderr from uvicorn (structured log lines); `LOG_LEVEL` controls verbosity; no secrets are logged |
| Change a role / deactivate a user | Admin UI or `PATCH /api/v1/users/{id}`; effective on the user's next request |
| Enable `delete_record` | Admin UI/tools page or `PATCH /api/v1/tools/{id} {"is_enabled": true}`; audited |
| Change model | Ollama: set `OLLAMA_MODEL` and `LLM_REASONING` (default `false`; `true` only for thinking models with a larger `LLM_MAX_TOKENS`), pull it with `ollama pull <model>`, restart backend. Gemini: set `GEMINI_MODEL` (and keep `LLM_PROVIDER=gemini` + `GEMINI_API_KEY`), restart backend |
| Rotate JWT secret | Change `JWT_SECRET_KEY` and restart; all sessions are invalidated and users must log in again |
| Rate limits | Tune `RATE_LIMIT_*` env vars; keep `RATE_LIMIT_ENABLED=true` outside tests |

### Audit immutability note

The database triggers added by migration `0002_audit_append_only` reject any `UPDATE`,
`DELETE` or `TRUNCATE` on `audit_logs`, even from the application role. Only a superuser who
explicitly disables the triggers (or drops them via a migration) can alter history — that is
the intended tamper resistance. Database superuser credentials must therefore be protected
and never used by the application (`DATABASE_URL` should use `aegentix_app` /
`MIGRATION_DATABASE_URL` the owner role).

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `ValidationError: jwt_secret_key` on startup | `JWT_SECRET_KEY` missing or shorter than 32 characters. Copy `.env.example` to `.env` and set it |
| `ValidationError: GEMINI_API_KEY is required when LLM_PROVIDER=gemini` on startup | `LLM_PROVIDER=gemini` but `GEMINI_API_KEY` is missing/blank in the root `.env`; add the key or switch back to `LLM_PROVIDER=ollama` |
| Backend exits with `connection refused` to PostgreSQL | Database not running or `DATABASE_URL` wrong; verify with `pg_isready` |
| `alembic upgrade head` fails with permission errors | Use a role that owns the schema or set `MIGRATION_DATABASE_URL` to the migration role |
| Browser requests fail with `403 CSRF_VALIDATION_FAILED` | Frontend must call the API via `http://localhost:5173` (Vite/nginx proxy) so `Origin` is in `CORS_ORIGINS`; the CSRF token from login/`/auth/me` must be sent in `X-CSRF-Token`. Refreshing after login re-syncs it |
| CORS error in the browser console | Add your frontend origin (scheme + host + port, no trailing slash, no wildcard) to `CORS_ORIGINS` |
| `401 INVALID_TOKEN` / `TOKEN_EXPIRED` right after login | Cookies are `Secure` while using plain HTTP (`ENVIRONMENT=production` or `COOKIE_SECURE=true`); use HTTPS or disable `COOKIE_SECURE` for local HTTP |
| Chat returns `FAILED` with `LLM_UNAVAILABLE` | Ollama: not running, wrong `OLLAMA_BASE_URL`, model not pulled (`ollama pull qwen3:4b`), unsupported thinking flag with `LLM_REASONING=true` (set `false`), or stream stalled longer than `LLM_TIMEOUT_SECONDS`. Gemini: missing/invalid `GEMINI_API_KEY`, API not enabled for `GEMINI_MODEL`, quota/rate limit, network/DNS issue, or request timeout (`LLM_TIMEOUT_SECONDS`) |
| Chat returns `FAILED` with `LLM_INVALID_OUTPUT` | The provider was reachable but returned empty, truncated or schema-invalid JSON; no action was taken. Ollama: keep `LLM_REASONING=false` and raise `LLM_MAX_TOKENS` if output is truncated. Gemini: raise `LLM_MAX_TOKENS` if output is truncated. In both cases rephrase requests that invite an unavailable action (the prompt tells the model to answer directly instead of inventing a tool) |
| `delete_record` proposal blocked with `TOOL_DISABLED` | Expected by default. An ADMIN enables it on the Tools page (or `PATCH /api/v1/tools/{id}`) before it can create approval requests |
| Chat returns `BLOCKED` with `INVALID_TOOL_ARGUMENTS` | The model proposed arguments outside the strict tool schema. The backend already allows one schema-repair turn, so this means the corrected proposal was still invalid (or the budget was used). Nothing ran; inspect the `policy_decision` audit event's `validation_errors`, retry with a clearer request, or configure a stronger model via `OLLAMA_MODEL` / `GEMINI_MODEL` |
| Chat returns `FAILED` with `RECORD_NOT_FOUND` | The agent looked up an ID that is not an active record owned by the caller, and after one explanation turn still repeated the failing call (or needed more steps than `AGENT_MAX_ITERATIONS`). Ask for the record list first so the model uses a real ID |
| Two invalid/failing tool proposals end the execution | Expected: only one recovery turn (`MAX_RECOVERY_ATTEMPTS = 1`) is allowed per execution, so repeated invalid arguments end `BLOCKED` and repeated failing tool calls end `FAILED`; each proposal is still audited and invalid arguments never reach the executor |
| Approval returns `409 APPROVAL_EXPIRED` | TTL (`APPROVAL_TTL_MINUTES`, default 30) elapsed; ask the user to resubmit |
| `429 RATE_LIMITED` with `Retry-After` | Hit configured per-IP/per-user limits; wait, or tune `RATE_LIMIT_*` for local demos |
| Backend test suite exits with "requires a PostgreSQL test database" | Set `AEGENTIX_TEST_DATABASE_URL` to a reachable PostgreSQL test database |
| Test cleanup fails with `insufficient_privilege` on `audit_logs` | Test DB role cannot bypass triggers for `TRUNCATE`; use a superuser test role |
| `relation "checkpoints" does not exist` | Checkpointer setup failed or was disabled; keep `AUTO_SETUP_CHECKPOINTER=true` and ensure DB permissions allow DDL for the PostgreSQL checkpointer |
| Windows `alembic` stderr shown in red by PowerShell | Harmless logging; scripts use `$ErrorActionPreference='Continue'` and check exit codes |
| Docker not available locally | Use the native development path (section 3); no container runtime is required for the MVP |

## 9. Production readiness checklist

Before exposing an internet-facing deployment:

1. Set `ENVIRONMENT=production` (disables `/docs`, forces `Secure` cookies), serve the
   frontend and `/api` behind HTTPS on a single origin with a TLS terminator (HSTS and any
   CSP belong at the proxy; add a strict `Content-Security-Policy` there).
2. Generate unique high-entropy `JWT_SECRET_KEY` and DB passwords; store them in a secret
   manager, not in a committed file.
3. Run the app as the least-privilege `aegentix_app` role; run migrations with a separate role.
   Restrict network access to PostgreSQL.
4. Move rate limiting to Redis or an edge proxy and run a single backend worker (or add shared
   coordination + shared rate-limit store) — see `docs/security.md` §13.
5. Schedule `python -m app.cli expire-approvals` periodically.
6. Back up PostgreSQL (including checkpoint tables) and test restore.
7. Verify the Docker image builds and the compose stack passes a real smoke test on a host
   with Docker; it has not been executed in the delivery environment.
8. Add monitoring/alerting on `GET /api/v1/health`, 5xx rates and `409/403` spikes, and ship
   logs to a central store.
9. Re-review the known MVP limitations in `docs/security.md` §13 and schedule items such as
   token revocation, password reset/MFA and an external audit archive as needed.
