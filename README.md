# AEGENTIX

> **Intelligent Agents. Secured Actions.**

AEGENTIX is a secure AI agent orchestration platform. An LLM can understand a request and
propose a tool call, but it never authorizes its own actions: deterministic backend guardrails,
role-based access control, a policy engine and persistent human approvals decide whether
anything executes — and every decision is written to an append-only audit log.

Built with **FastAPI + LangGraph + PostgreSQL** on the backend, **React + TypeScript + Vite +
Tailwind CSS** on the frontend, and a configurable LLM provider: **local Ollama** (default, no
paid APIs required) or the **Google Gemini API** (`GEMINI_API_KEY` in the backend `.env`).

---

## What it does

- **AI agent chat** — natural-language requests are screened by input guardrails, planned by a
  LangGraph workflow backed by the configured LLM provider (local Ollama by default, or the
  Google Gemini API), and answered with tool results.
- **Six registered tools** — `search_records`, `get_record_details`, `search_knowledge`,
  `create_record`, `update_record`, `delete_record`. Every tool has a strict input schema, a
  required permission, a risk class and an admin-controlled enabled flag.
- **Human-in-the-loop approvals** — `delete_record` is HIGH risk, disabled by default and
  always paused for approval. The workflow is checkpointed in the database so pending
  approvals survive restarts. Approvals are bound to the exact canonical action payload +
  SHA-256 hash, expire after a configurable TTL, can never be self-reviewed, and execute
  **at most once** — or never, if rejected, expired or tampered with.
- **Role-based access control** — `VIEWER`, `OPERATOR`, `ADMIN`, with ownership isolation that
  even admins cannot bypass for records or conversations.
- **Guardrails** — prompt-injection screening, deterministic policy engine, strict Pydantic
  argument validation, output validation with credential redaction, CSRF/Origin protection,
  security headers, 1 MB body cap and rate limiting.
- **Audit everything** — append-only `audit_logs` enforced by database triggers, with
  redacted details and an admin audit viewer.
- **Enterprise-style dashboard** — dashboard, agent chat, approvals dossier, tools,
  execution history/detail, audit logs, users/roles and settings, with light and dark themes.

## Architecture at a glance

```text
Browser (React SPA, HttpOnly cookie + CSRF header)
   │  same origin: Vite proxy (dev) / nginx (Docker)
   ▼
FastAPI  ── middleware: CORS allowlist, CSRF/Origin, 1 MB body cap, security headers
   │
   ├── Auth & RBAC (JWT, DB re-read of role/is_active, ownership scoping)
   │
   ├── Agent chat ─► Input guardrail ─► LangGraph
   │                                    agent ─► policy ─┬─ ALLOW ─────────► execute tool
   │                                         ▲          ├─ BLOCK ─────────► blocked
   │                                         │          └─ REQUIRE_APPROVAL
   │                                         │                 ▼
   │                                         │          approval request + interrupt (persisted)
   │                                         │                 ▼ reviewer approves/rejects
   │                                         └──────── review_decision (revalidate) ─► execute once
   │
   ├── Tool registry / Approvals / Users / Audit / Dashboard / Settings APIs
   │
   └── PostgreSQL (app data + LangGraph checkpoints; optional SQLite checkpointer)
```

More detail: [`docs/architecture.md`](docs/architecture.md) and
[`docs/security.md`](docs/security.md).

## Repository layout

```text
.
├── AGENTS.md                  Project instructions and engineering rules
├── README.md
├── .env.example               Environment template (copy to .env; never commit .env)
├── docker-compose.yml         PostgreSQL + backend + nginx frontend
├── backend/                   FastAPI app, LangGraph agent, tools, tests, Alembic migrations
│   ├── app/                   core, api, agents, guardrails, tools, approvals, audit, models, schemas
│   ├── migrations/            0001_initial, 0002_audit_append_only
│   ├── tests/                 unit, integration, security (pytest, deterministic FakeLLMProvider)
│   ├── requirements.txt / requirements-dev.txt / pyproject.toml
│   ├── Dockerfile / .dockerignore
├── frontend/                  React + TypeScript + Vite + Tailwind SPA (Vitest + Playwright)
├── docs/
│   ├── architecture.md
│   ├── security.md
│   ├── api.md
│   └── operations.md
└── scripts/                   dev / seed / seed-demo / test-backend / test-e2e (.ps1 and .sh)
```

## Quick start (native development)

Prerequisites: Python ≥ 3.11, Node ≥ 20, PostgreSQL ≥ 14, and either a local Ollama server
(`ollama pull qwen3:4b`, the default local model) or a Google Gemini API key. Thinking is
disabled by default (`LLM_REASONING=false`) so Qwen3 returns a reliable JSON decision instead of
spending the token budget on hidden reasoning; on CPU-only hosts local model turns can take
minutes. For much faster turns, set `LLM_PROVIDER=gemini`, `GEMINI_API_KEY=...` and optionally
`GEMINI_MODEL` (default `gemini-3.5-flash-lite`) in the git-ignored `.env`. Never put the key in
frontend/VITE variables or commit it; with Gemini, prompts and tool results are sent to Google's
API. See `docs/operations.md` §3.4 for setup, timing and model options.

```powershell
# 1. Configure
Copy-Item .env.example .env    # then edit DATABASE_URL, JWT_SECRET_KEY, etc.

# 2. Backend environment
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
cd ..

# 3. Database: migrate + seed (PostgreSQL must be running; see docs/operations.md §3.1)
.\scripts\seed.ps1

# 4. First administrator (public registration only creates VIEWERs)
cd backend
.\.venv\Scripts\python.exe -m app.cli create-admin --username admin --email admin@example.com
cd ..

# 5. Frontend dependencies
cd frontend
npm install
cd ..

# 6. Start both servers (backend http://127.0.0.1:8000, frontend http://localhost:5173)
.\scripts\dev.ps1
```

On Linux/macOS use the `.sh` scripts (`scripts/seed.sh`, `scripts/dev.sh`) and
`python3 -m venv .venv` / `.venv/bin/python`. Open **http://localhost:5173** and sign in.
Row-level instructions and database role setup are in [`docs/operations.md`](docs/operations.md).

### Optional mock data for local testing

After the normal seed, you can create opt-in demo accounts, sample records and extra knowledge
articles for UI and agent testing:

```powershell
.\scripts\seed-demo.ps1      # prompts for one shared demo password (input is hidden)
# non-interactive: cd backend; .\.venv\Scripts\python.exe -m app.cli seed-demo --password-stdin
```

The command creates:

- `demo_admin` (ADMIN) with 3 owned records, `demo_operator` (OPERATOR) with 4 and
  `demo_viewer` (VIEWER) with 3 — **10 mock records** in total, so ownership and RBAC can be
  tested across accounts.
- **5 extra sample knowledge articles** (leave, travel/expense, remote work, incident reporting,
  onboarding), bringing the knowledge base to **11 articles**.

The shared password is validated with the registration rules, hashed per account with Argon2id
and never hardcoded, logged or printed. The command refuses `ENVIRONMENT=production`, is
idempotent (existing users, passwords, roles and data are never overwritten; soft-deleted demo
records are not duplicated or restored), and writes `user_registered` audit events tagged
`provisioned_by: demo_seed`. Use the demo accounts in the scenario below; mock records remain
subject to the same ownership, policy and approval rules as any other data.
[`docs/operations.md`](docs/operations.md) §3.3 lists the mock records.

### Quick start (Docker Compose)

```bash
cp .env.example .env           # set POSTGRES_PASSWORD, JWT_SECRET_KEY, ...
docker compose up --build -d
docker compose exec backend python -m app.cli create-admin --username admin --email admin@example.com
```

Open http://localhost:5173. > **Note:** Docker was not installed in the environment where this
MVP was finished, so the images and compose stack are authored and statically reviewed but
have **not** been built or run there. See [`docs/operations.md`](docs/operations.md) §5.

## Roles and permissions

| Capability | VIEWER | OPERATOR | ADMIN |
|---|:---:|:---:|:---:|
| Chat with the agent | ✓ | ✓ | ✓ |
| Search / view **own** records and shared knowledge | ✓ | ✓ | ✓ |
| Create / update **own** records | – | ✓ | ✓ |
| Request deletion of **own** record (needs approval) | – | ✓ | ✓ |
| Review others' approval requests (never own) | – | ✓ | ✓ |
| Enable/disable tools | – | – | ✓ |
| Manage users and roles | – | – | ✓ |
| Read audit logs | – | – | ✓ |

Ownership is absolute: no role, including `ADMIN`, can read or mutate another user's records,
sessions or executions through the API. The full matrix with permissions is in
[`docs/security.md`](docs/security.md) §3.

## Demo scenario

Use your own accounts or the optional demo accounts above (`demo_admin`, `demo_operator`,
`demo_viewer`).

1. Sign in as an `ADMIN`, open **Tools**, enable `delete_record` (disabled by default).
2. In another browser/profile, sign in as an `OPERATOR` and open **Agent Chat**. Ask:
   *"How does human approval work in AEGENTIX?"* → the agent searches the shared knowledge base
   and answers.
3. Ask: *"Create a record titled 'Quarterly notes' with content '...'"* → `create_record` runs
   (MEDIUM risk, permitted for OPERATOR) and the execution trace shows the tool call.
4. Ask: *"Delete my 'Quarterly notes' record"* → the agent proposes `delete_record`; the backend
   pauses with **PENDING_APPROVAL**, stores the canonical payload + SHA-256 hash, and shows an
   approval dossier banner. Nothing is deleted.
5. As the `ADMIN` (or another `OPERATOR`), open **Approvals**, select the dossier, review the
   payload/hash/reason/risk/expiry, and **Approve** (or **Reject**).
   * Approve → the suspended workflow resumes, revalidates everything, and soft-deletes the
     record **exactly once**; the execution becomes `COMPLETED` and `sensitive_operation_executed`
     is audited.
   * Reject → the execution becomes `REJECTED`; the action never executes.
6. Check **Execution history**, the **Dashboard**, and (as ADMIN) **Audit Logs** to see the full
   trace.

## Testing

| Area | Command | Notes |
|---|---|---|
| Backend lint | `backend\.venv\Scripts\ruff.exe check app tests` (from `backend/`) | Ruff `E,F,I,B,UP`, line length 110 |
| Backend tests | `.\scripts\test-backend.ps1` or `./scripts/test-backend.sh` | Pytest unit + integration + security against PostgreSQL; `FakeLLMProvider`, no Ollama required. Supports-passing args, e.g. `-NoLint tests\unit -q` |
| Frontend lint/test/build | `cd frontend; npm run lint; npm run test; npm run build` | Vitest + React Testing Library |
| Frontend E2E | `cd frontend; npm run test:e2e` or `.\scripts\test-e2e.ps1` | Playwright Chromium; API mocked at the network layer |

Backend status at hand-off: `ruff check app tests` clean; **204 tests passed** in 125 s (unit,
integration, security). The suite needs a PostgreSQL test database (default
`postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test`, override
`AEGENTIX_TEST_DATABASE_URL`). Test highlights: auth cookie/CSRF/JWT abuse, RBAC and
self/last-admin protection, agent tool loop and ownership isolation, prompt-injection
blocking, bounded tool-schema and tool-failure recovery, approval lifecycle incl.
expiry/tampering/concurrency/restart persistence and
deactivated-requester failure, audit trigger immutability, SQL injection payloads, output
redaction, error envelope and body cap, and opt-in mock-data seeding (idempotency, password
validation, no plaintext secrets in audit/output, production refusal).

Frontend status at hand-off: `npm run format:check`, `npm run typecheck`, `npm run test`
(14 files / 79 tests), `npm run test:e2e` (28 Playwright Chromium tests) and `npm run build`
all pass; `npm run lint` reports 0 errors and 8 `react-refresh/only-export-components`
warnings. See `frontend/README.md` for pages, scripts and test coverage.

Live local smoke (real PostgreSQL, FastAPI, Vite and Ollama `qwen3:4b`, no paid APIs) also
verified admin cookie login, operator promotion, knowledge search, a `delete_record` request
parked for approval, approval through the UI executing exactly once with a duplicate `409`,
role denials and the append-only audit trail. After the LLM failure fix (`LLM_REASONING=false`,
4096-token budget, distinct `LLM_INVALID_OUTPUT` mapping and tool-result stop rule), the exact
email-draft request that previously failed completed with a draft and no tool calls, and a
knowledge query ran one search then answered. The opt-in mock seed was also verified live:
`demo_admin`, `demo_operator` and `demo_viewer` signed in through the Vite proxy, dashboard
summaries reported 3/4/3 owned records and 11 knowledge articles, and a rerun created no
duplicates. Details and CPU timings are in `docs/operations.md` §4.3.

Live recovery verification: the two previously failing admin requests now complete through the
Vite proxy. `Show all my records.` (execution 20, 249.5 s CPU) called `search_records` once with
`{"limit": 20}` and answered with the owned record "AI Agent Security". `Show details of record
ID 101` (execution 21, 149.1 s CPU) recorded one `RECORD_NOT_FOUND` tool failure, spent its one
recovery turn, and replied "No active record with ID 101 was found in your records." Both
executions finished `COMPLETED` with no approval or side effect; details are in
`docs/operations.md` 4.3.

## Security highlights

- The LLM is never trusted as an authorization source: deterministic policy engine + strict
  tool schemas (`extra="forbid"`, `strict=True`) + execution-time revalidation.
- JWT in an `HttpOnly` cookie with `SameSite=Strict` (plus Bearer mode for API clients),
  double-submit CSRF token and `Origin` allowlist on every unsafe cookie request.
- Approvals bind the canonical `{tool_name, arguments}` payload with SHA-256, ignore client
  payloads, lock rows on decision, expire after TTL, reject tampering, and use unique
  idempotency keys so approved actions execute at most once. They survive backend restarts.
- Append-only audit log enforced by PostgreSQL/SQLite triggers; sensitive keys and token-shaped
  strings are redacted before storage and from agent output.
- Argon2id password hashing, generic error responses without stack traces or echoed inputs,
  security headers, 1 MB body cap, per-IP/per-user rate limits.

Deliberate MVP limitations (single-worker in-memory rate limiting, no token revocation list or
MFA/password reset, untrusted external/local LLM provider data handling, soft delete only,
Docker not executed in the build environment) are listed in [`docs/security.md`](docs/security.md)
§13.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — components, workflow, data model, deployment topology
- [`docs/security.md`](docs/security.md) — threat model, controls, verified security tests, limitations
- [`docs/api.md`](docs/api.md) — every endpoint, schemas, error codes, tool argument schemas, example flow
- [`docs/operations.md`](docs/operations.md) — configuration reference, setup, tests, Docker, runbooks, troubleshooting
- [`AGENTS.md`](AGENTS.md) — project objective, rules and definition of done

---

**Intelligent Agents. Secured Actions.**
