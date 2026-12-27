# AEGENTIX Regression Report

**Baseline:** branch `main`, commit `c263d9a` (includes the previously completed chat-error fix commits `2767f45` and `c263d9a`).
**Working tree:** clean at QA start except untracked `docs/testing/`; no application source, configuration, migration or dependency file was changed during this QA cycle. QA scripts and raw logs are under gitignored `.local/qa/`.
**Purpose:** confirm that the baseline's existing automated and end-to-end behavior still works across all critical paths (auth, RBAC, agent tools, guardrails, approvals, audit, UI), and define the regression surface that must be rerun when the open defects are remediated.

## 1. Baseline suite results (all executed, all green)

| Layer | Command (from repo root unless noted) | Result | Log / evidence |
|---|---|---|---|
| Backend lint | `backend\.venv\Scripts\ruff.exe check app tests` (in `backend`) | PASS — All checks passed | `.local/qa/backend_ruff.log` |
| Backend tests | `backend\.venv\Scripts\python.exe -m pytest` (in `backend`, PostgreSQL `aegentix_test`, FakeLLMProvider) | **204 passed in 140.66s** | `.local/qa/backend_pytest.log`; `evidence/backend_collected_tests.txt` |
| Frontend format | `npm run format:check` (in `frontend`) | PASS — exit 0 | `.local/qa/frontend_format_check.log` |
| Frontend typecheck | `npm run typecheck` | PASS — exit 0 | `.local/qa/frontend_typecheck.log` |
| Frontend lint | `npm run lint` | PASS — exit 0, 0 errors, 8 pre-existing `react-refresh/only-export-components` warnings | `.local/qa/frontend_lint.log` |
| Frontend unit/component | `npm run test` (Vitest) | **14 files, 79 tests passed** | `.local/qa/frontend_test.log` |
| Frontend mocked E2E | `npm run test:e2e` (Playwright, Chromium, mocked backend) | **28 tests in 6 specs passed (1.5m)** | `.local/qa/frontend_e2e.log`; specs `auth`, `agent`, `approvals`, `dashboard-settings`, `rbac`, plus suite config |
| Frontend build | `npm run build` | PASS — exit 0 | `.local/qa/frontend_build.log` |
| Dependency audit (Python) | OSV.dev batch query for 76 installed packages | 0 matching advisories | `evidence/python_osv_audit.json` |
| Dependency audit (npm) | `npm audit --json` / `--omit=dev` | 22 total (3 critical, 8 high, 9 moderate, 2 low); 3 runtime high via `react-router-dom` 6.30.1 | `evidence/npm_audit_details.txt` |
| Python consistency | `pip check` | PASS — no broken requirements | QA session log |

Backend test distribution (collected): admin 14, agent integration 25, approvals 15, auth 22, seed/demo 5, smoke 1, access-control 12, audit-integrity 5, agent prompts 7, guardrails 32, LLM provider 9, policy engine 34, security helpers 22 = **204**. Expected failures: none; there were no skipped/xfailed tests observed in the run summary (`204 passed`).

## 2. Live regression paths (native stack)

These paths were exercised in addition to the mocked/automated suites, on the baseline commit with real PostgreSQL, real FastAPI, real Vite frontend and real local `qwen3:4b`:

| Path | Verification | Result |
|---|---|---|
| Synthetic account login (Arjun ADMIN, Priya OPERATOR, Karthik VIEWER), email login, generic failure, malformed payloads, registration restrictions, cookie flags, strict JWT, logout CSRF/Origin, auth rate limit | `live_api_qa.py` AUTH-01..10 | 10/10 PASS; AUTH-09 `NOT IMPLEMENTED` (stateless JWT limitation) |
| RBAC matrix for users, audit, approvals, tools, settings, dashboard, role changes | `live_api_qa.py` RBAC-01..08; UI role checks; backend admin tests | PASS |
| Ownership IDOR on completed and rejected executions (ADMIN and VIEWER get 404 for Priya's executions) | `verify_approval.py` RBAC-09; `verify_rejection.py` RBAC-10 | PASS |
| Validation, pagination, headers, CORS, SQL injection payloads | `live_api_qa.py` API-01..06, SEC-01; `live_extra_qa.py` API-07/08 | PASS |
| Database migration head, FKs, unique constraints, timestamptz, append-only triggers, no orphans, Argon2id | `live_api_qa.py` DB-01..03, AUDIT-01; `db_audit_checks.py` DB-04..10, SEC-02 | PASS (8/8 DB checks) |
| Real Qwen: viewer read, viewer blocked create, operator create, operator search, missing record, knowledge search, delete pause | `live_agent_qa.py` LLM-01..04, 06..08 | 7 PASS; LLM-05 FAIL (BUG-09/BUG-10) |
| Prompt-injection and oversized-prompt blocking before LLM | `live_extra_qa.py` SEC-03, API-07, API-08 | PASS |
| Pending approval survives backend restart | `verify_restart.py` | PASS (56 checkpoints) |
| Approve in live UI → soft delete → exactly-once execution → audit trail → duplicate decisions 409 | `live_ui_qa.mjs`, `ui_followup.mjs`, `verify_approval.py` | PASS (9/9) |
| Reject in live UI → no execution → record active → duplicate decisions 409 → requester view | `ui_followup.mjs`, `verify_rejection.py` | PASS (7/7 scripted; BUG-11 duplicate rejection audit event found on review) |
| Rejection audit / approval audit events | `live_rejection_verify.py` HITL-10; `live_approval_verify.py` HITL-04 | Approval trail PASS; rejection trail duplicate terminal event FAIL (BUG-11) |
| Browser flows: admin dashboard/users/tools/settings/theme persist/sign-out, audit filter, operator nav/denied routes, requester ledgers, live Qwen chat thread, reviewer dossier/dialog, rejection dialog, mobile 390px viewer | `live_ui_qa.json`, `ui_followup.json`, screenshots | PASS after explaining three harness false negatives (see `TEST_EXECUTION_REPORT.md` §6) |
| Secrets and log hygiene | `secret_scan.py` (2083 files + QA logs) | PASS — no real credentials or token leaks |
| HTTP performance | `perf_qa.py` (6 scenarios) | 0 errors; details in `PERFORMANCE_REPORT.md` |
| Chunked >1 MB body cap | `live_extra_qa.py` SEC-04 | FAIL (BUG-06) |
| Redirect sanitizer probe | `redirect_probe.mjs` | FAIL 2/9 off-origin (BUG-05) |

## 3. Changes made during QA and regression impact

- **Product code / config / dependencies / migrations:** none. Consequently there is no "post-fix" regression run to compare against baseline, and no regression was introduced by QA.
- **Dev database `aegentix`:** untouched; read-only snapshot recorded in `TEST_ENVIRONMENT.md` (5 users, 12 records with 11 active, 11 knowledge, 6 tools, 22 executions, 148 audit logs, 1 EXECUTED approval).
- **QA database `aegentix_qa`:** isolated, recreated by QA setup scripts, seeded, then used for all live tests. Some QA data is intentionally left in place (two QA records, approvals 1/2, execution 5 stale `RUNNING`) so evidence remains reproducible against the same stack state; it is not part of the repository or dev DB.
- **Repository artifacts added:** `docs/testing/` (11 reports + `evidence/`) and gitignored `.local/qa/` (scripts/logs/credentials store). No tracked file was modified.

## 4. Defects carried forward (not regressions; present at baseline)

| Bug | Severity | Regression-relevant behavior | Existing test coverage at baseline |
|---|---|---|---|
| BUG-05 / BUG-12 | HIGH (dep) / MEDIUM (dev) | `npm audit` advisories; redirect sanitizer accepts backslash/tab payloads | No sanitizer test for those payloads; existing 79 Vitest / 28 E2E passed |
| BUG-09 | MEDIUM | Duplicate identical state-changing tool calls across iterations; loop may end non-terminal | FakeLLM tests cover iteration cap but not identical repeated write calls |
| BUG-01 | MEDIUM | `TOOL_TIMEOUT_SECONDS` advertised, unenforced | No timeout test exists (setting only checks exposure) |
| BUG-06 | LOW | Chunked body bypasses 1 MB cap | Header-based 413 test passes; no chunked test |
| BUG-04, BUG-07, BUG-10, BUG-11, BUG-03, BUG-02, BUG-08 | LOW/INFO | Config validator no-op, template password, stale RUNNING, duplicate rejection audit event, dead `needs_rehash`, result-shape-only validation, nginx asset headers | Each has little or no direct baseline test (see `BUG_REGISTER.md` retest plans) |

None of these are caused by the prior chat-error fix commits; they are baseline gaps/defects documented with reproductions.

## 5. Regression checklist for remediation change sets (must run after any fix)

1. **Backend:** `ruff check app tests`; full `pytest` against PostgreSQL test DB. New tests per fix:
   - BUG-01: slow/locked tool times out within `tool_timeout_seconds`, savepoint rolled back, `TOOL_TIMEOUT` recorded.
   - BUG-02: wrong-shape per-tool results rejected (`INVALID_TOOL_RESULT`).
   - BUG-03: `needs_rehash`/login upgrade behavior (or helper removed with test updated).
   - BUG-06: chunked >1 MB returns 413; existing Content-Length 413 test remains green.
   - BUG-09: FakeLLM repeated identical `create_record`/`update_record` executes once; deterministic completion.
   - BUG-10: stale `RUNNING` execution reconciled on startup with failure audit; pending approvals still survive.
   - BUG-11: rejection produces exactly one `agent_execution_rejected`; resume failure after commit still leaves terminal state safe.
   - BUG-04: settings rejects `SameSite=None` without effective `Secure`.
2. **Frontend:** `npm run format:check`, `typecheck`, `lint`, `test`, `build`, `test:e2e`; new Vitest cases for `sanitizeRedirect` covering `redirect_probe.mjs` payloads (`9/9` same-origin); confirm route guards and approval dialogs unchanged.
3. **Dependencies:** `npm audit --json` and `npm audit --omit=dev` (0 critical/high runtime; dev critical/high resolved or accepted); OSV/dev audit for any Python changes.
4. **Live smoke (isolated QA DB, not dev DB):**
   - `live_api_qa.py` (expect 32 PASS + AUTH-09 still documented limitation or implemented);
   - `live_agent_qa.py` LLM-01..08 (specifically LLM-05 must become PASS: 1 update row + COMPLETED; LLM-07 duplicate-call behavior reduced or explained);
   - pending → restart → UI approve (`verify_restart.py`, `verify_approval.py` 9/9);
   - UI reject (`ui_followup.mjs`, `verify_rejection.py` 7/7 with updated HITL-10 count assertion);
   - `live_extra_qa.py` (SEC-04 must become PASS with 413);
   - `secret_scan.py` clean; `perf_qa.py` regression thresholds (no >20% degradation in health/mixed p95 on the same host, noting the host is shared with Ollama).
5. **Deployment (when Docker is available):** `docker compose config`; build both images; `docker compose up` health convergence; nginx header check for `/` and `/assets/`; unedited `.env.example` must fail fast; volume persistence across recreate.
6. **Documentation:** update `FEATURE_INVENTORY.md`, `BUG_REGISTER.md` statuses/retests, `TEST_CASES.md` statuses and totals, and re-issue the readiness classification.

## 6. Regression conclusion

The baseline is stable across its existing automated suites and all live end-to-end happy paths tested: **204/204 backend tests, 79/79 Vitest tests, 28/28 mocked Playwright tests, all frontend static gates, 32/33 live API checks (1 not implemented), 8/8 DB checks, 9/9 approval checks, 7/7 scripted rejection checks, restart persistence, and 6/6 error-free performance scenarios**. The failures found are pre-existing baseline defects (12 registered) and documented limitations, not regressions from recent changes. Because no fixes were applied in this cycle, all remediation items remain open with a concrete regression checklist above.
