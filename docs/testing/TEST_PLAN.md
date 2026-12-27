# AEGENTIX Test Plan

## 1. Purpose and scope

This plan defines the independent QA/testing engagement for AEGENTIX commit `c263d9a`: verify that the secure AI-agent orchestration platform matches its documented behavior and security model, discover and reproduce defects, re-run existing automated suites, exercise the native stack end-to-end with real local Qwen inference and a real PostgreSQL database, assess security/performance/reliability/deployment readiness, and produce honest evidence and readiness classification.

### In scope

- Authentication, JWT/bearer/cookie sessions, CSRF/Origin/CORS, security headers, password hashing, rate limiting.
- RBAC and ownership isolation across VIEWER/OPERATOR/ADMIN using synthetic Arjun/Priya/Karthik accounts.
- Database schema/migrations/constraints/triggers/timestamps/soft delete.
- Record CRUD via agent tools (create/search/details/update/delete) and knowledge search.
- Agent orchestration: LangGraph nodes, interrupts, checkpointer persistence, iteration limits, guardrails, policy engine, output validation/redaction.
- Local Ollama `qwen3:4b` provider: actual prompts for read, blocked permission, create/update/search, missing record, knowledge search, delete approval; latency/failure behavior.
- Human-in-the-loop approvals: creation, self-review block, role checks, exactly-once execution, rejection, expiry, tampering, duplicate/concurrent approvals, persistence across backend restart, UI confirmation/outcome.
- Audit logging: event coverage, redaction, append-only DB triggers, admin-only access, traceability.
- API contracts: 23 routes, status codes, error envelope, pagination, request limits, no stack traces/secrets.
- Frontend: build/type/lint/format/unit/mocked-e2e plus fresh live-browser desktop and mobile checks against the real QA backend/DB, including live Qwen chat, approvals approval, role-based nav/denials, theme, accessibility basics, console errors, no token storage.
- Security audit: authorization bypass/IDOR, SQL injection, prompt injection, output leakage, CSRF, open redirect/sanitizer, dependency vulnerabilities, secret scanning, config hardening, audit integrity.
- Performance: non-LLM API latency/throughput at 1/5/10 virtual users; CPU-only model turn latency; CPU/RAM during runs.
- Reliability: backend restart with pending approval and workflow resumption, DB persistence, migration head.
- Deployment/static review of Dockerfiles, Compose, nginx, environment template, scripts, dependency manifests.

### Out of scope / constraints

- No destructive security testing against external systems; all live mutations stay in isolated `aegentix_qa`.
- Real dev database `aegentix` is preserved read-only; no data reset/truncation of dev data.
- No model downloads, dependency installs/upgrades, commits/pushes/deploys, or paid API usage.
- Docker execution not possible (Docker unavailable); static review only and `BLOCKED` test status.
- No subagent execution was available (usage limits); all audit/testing performed directly.
- `pip-audit` unavailable; OSV.dev batch API used instead.

## 2. Test approach and levels

| Level | What was executed | Tooling / evidence |
|---|---|---|
| Static review | Source modules, config, migrations, frontend routes, Docker/nginx/Compose, docs consistency, dependency manifests | Manual source inspection; `secret_scan.json`; `defect_repros.json`; `npm_audit_details.txt` |
| Unit/component | Guardrails, policy engine, prompts, provider parsing/failures, security helpers; 14 Vitest files | pytest 204 tests; Vitest 79 tests |
| Integration (mocked LLM) | FastAPI TestClient + PostgreSQL test DB + `FakeLLMProvider`: auth, admin, agent, approvals, seed, smoke, security tests | `backend_pytest.log`; `backend_collected_tests.txt` |
| End-to-end mocked UI | Playwright 28 specs with stateful mocked backend | `frontend_e2e.log` |
| Live API/DB integration | Real FastAPI on 8000 + PostgreSQL `aegentix_qa`, synthetic accounts, HTTP harness | `.local/qa/live_api_qa.py` → `live_api_qa.json`; `.local/qa/db_audit_checks.py` → `db_audit_checks.json` |
| Live agent evaluation | Real Ollama `qwen3:4b` sequential prompts, tool traces, DB verification, timings | `.local/qa/live_agent_qa.py`, `.local/qa/live_agent_continue.py` → `live_agent_qa.json` |
| Live browser UI | Playwright Chromium against Vite 5173 + QA backend 8000 (desktop + 390px mobile), real Qwen chat, approval UI, screenshots | `.local/qa/live_ui_qa.mjs` → `live_ui_qa.json`, `ui_*.png` |
| Live HITL/security/edge | Approval exactly-once/duplicate/reject/IDOR checks; prompt injection, chunked body cap, redirect sanitizer probes | `.local/qa/verify_approval.py`, `.local/qa/live_extra_qa.py` → evidence JSON |
| Performance | Non-LLM mixed endpoints 1/5/10 virtual users; system CPU/RAM sampling; Qwen turn timings | `.local/qa/perf_qa.py`, `.local/qa/sample_system.py` → `performance_qa.json` |
| Reliability | Backend restart while approval pending → UI approval resumes workflow using persisted LangGraph checkpoint; post-decision restart persistence | `live_ui_qa.json` + `live_approval_verify.json` + restart checks |
| Dependency audit | Python packages via OSV.dev batch; npm full + runtime-only audit | `python_osv_audit.json`, `npm_audit_details.txt` |

## 3. Test case ID scheme

| Prefix | Domain |
|---|---|
| `AUTH` | Authentication, sessions, tokens, CSRF, rate limit |
| `RBAC` | Roles, permissions, ownership/IDOR, admin functions |
| `DB` | Schema, migrations, constraints, triggers, integrity |
| `CRUD` | Record create/search/details/update/delete and soft delete |
| `AGENT` | Agent orchestration, recovery, iteration bounds, provider failures |
| `LLM` | Actual Qwen tool selection/grounding/latency/policy behavior |
| `TOOL` | Tool registry, schemas, enablement, execution semantics |
| `POLICY` | Deterministic policy/permission/argument decisions |
| `HITL` | Approval creation/review/expiry/rejection/integrity/exactly-once/UI |
| `GRAPH` | LangGraph state, checkpoints, interrupts, restart resume |
| `AUDIT` | Event capture, traceability, redaction, append-only, audit API |
| `API` | HTTP contracts, errors, limits, headers, pagination |
| `UI` | Frontend unit/e2e/live browser, responsive, theming, accessibility states |
| `SEC` | Security audit cases (injection, secrets, dependencies, config) |
| `PERF` | Latency/throughput/resource usage |
| `REL` | Restart persistence/failure recovery/reliability |
| `DEP` | Deployment artifacts and environment/config checks |

Every case in `TEST_CASES.md` records: ID, objective, preconditions, input, steps, expected, actual, evidence/log reference, and status.

## 4. Status definitions

| Status | Meaning |
|---|---|
| `PASS` | Executed; actual result matched expected with concrete evidence |
| `FAIL` | Executed; actual result contradicted expected; defect recorded in `BUG_REGISTER.md` |
| `BLOCKED` | Cannot be executed in this environment (e.g., Docker unavailable) |
| `SKIPPED` | Intentionally not executed under documented constraint/decision (e.g., destructive external test) |
| `NOT IMPLEMENTED` | Expected behavior/feature is absent from the product and marked as such (not a silently skipped test) |
| `NOT APPLICABLE` | Not relevant to this architecture/environment |

No unexecuted check is marked `PASS`; automated-suite group cases cite the full run log and are `PASS` only when the cited suite run passed.

## 5. Entry/exit criteria

**Entry criteria met:** repository at known commit; dev DB snapshotted read-only; isolated QA DB provisioned and migrated; synthetic accounts seeded; backend/frontend/Ollama/PostgreSQL running; existing suites executable; evidence directory ready.

**Exit criteria targeted:**
- All existing automated suites executed and results logged.
- All 17 ID domains represented in `TEST_CASES.md` with honest statuses.
- Live API/RBAC/DB/agent/UI/approval checks executed against real stack.
- Security findings classified with severity, file, reproduction, impact, root cause, remediation, retest status.
- Performance and reliability evidence collected.
- Defects registered with reproducible evidence; fixes applied only if safe and re-tested (none required beyond baseline).
- All 11 reports produced under `docs/testing/`, with consistent totals and explicit limitations.

## 6. Risk-based prioritization

1. **Critical:** authorization bypass, prompt-injection-to-execution, approval self-review/exactly-once, audit immutability, token/secret leakage.
2. **High:** approval/expiry/tamper integrity, ownership isolation, CSRF/CORS, tool argument validation, dependency runtime advisories, denial of service/body limits.
3. **Medium:** LLM failure handling, record CRUD correctness, agent recovery loops, UI role guards, performance on constrained hardware, tool timeout gap.
4. **Low/informational:** config validator hardening, output shape validation, rehash helper, docs/deployment placeholders.

## 7. Test data and isolation

- Synthetic QA accounts: `arjun` ADMIN, `priya` OPERATOR, `karthik` VIEWER (credentials only in gitignored `.local/qa/qa_accounts.json`; passwords never printed).
- `aegentix_qa` is dropped/recreated by `.local/qa/setup_qa_db.py`, migrated to head, base-seeded (6 tools/6 knowledge), and accounts provisioned.
- Dev DB `aegentix` was read-only snapshotted and never modified.
- `qa_temp_viewer` created by registration test in QA DB only.
- Agent live tests create/update/soft-delete only QA records owned by `priya`; approval pauses on `delete_record` for record in QA DB and is approved through the live UI by `arjun`.
- Rate-limit tests deliberately trigger HTTP 429 on QA backend; backend restarted afterwards.

## 8. Evidence and reporting

- All 11 reports: `docs/testing/FEATURE_INVENTORY.md`, `TEST_ENVIRONMENT.md`, `TEST_PLAN.md`, `TEST_CASES.md`, `TEST_EXECUTION_REPORT.md`, `SECURITY_AUDIT_REPORT.md`, `AI_AGENT_EVALUATION_REPORT.md`, `PERFORMANCE_REPORT.md`, `BUG_REGISTER.md`, `REGRESSION_REPORT.md`, `AEGENTIX_COMPLETE_TEST_REPORT.md`.
- Curated evidence JSON/logs/screenshots: `docs/testing/evidence/`.
- Raw scripts/logs: gitignored `.local/qa/` (credentials excluded from reports).
- Final classification options: `NOT READY` / `READY FOR DEVELOPMENT DEMO` / `READY FOR INTERNAL TESTING` / `READY FOR STAGING AFTER REMEDIATION` / `PRODUCTION READINESS ASSESSMENT REQUIRED`; classification is recorded in the complete report and execution report after all evidence is collected.
