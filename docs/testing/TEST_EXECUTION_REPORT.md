# AEGENTIX Test Execution Report

**Baseline:** commit `c263d9a` on `main` (working tree clean at QA start except untracked `docs/testing/`).
**Executed:** 2026-12-27 (local; UTC timestamps in evidence).
**Policy:** no production source code, configuration or dependency was modified during QA. This report records facts from the baseline; remediation is proposed in `BUG_REGISTER.md` and `AEGENTIX_COMPLETE_TEST_REPORT.md`.

## 1. Result summary

| Total discovered | Executed (PASS+FAIL) | PASS | FAIL | BLOCKED | SKIPPED | NOT IMPLEMENTED | NOT APPLICABLE |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 238 | 233 | 211 | 22 | 4 | 0 | 1 | 0 |

- Curated case catalog: 238 cases across all 17 domains (`TEST_CASES.md` is generated from the same catalog as these totals).
- FAIL cases map to 12 open defects in `BUG_REGISTER.md` (`BUG-01`..`BUG-12`) plus the documented limitation `AUTH-09` (`NOT IMPLEMENTED`).
- BLOCKED cases are the four Docker/Compose runtime checks (`DEP-01`..`DEP-04`); deployment artifacts were reviewed statically instead (`DEP-05`, `DEP-06`, `DEP-12`..`DEP-15`).
- No critical/high-severity authorization bypass, approval-integrity failure, secret disclosure or data-loss defect was found. High-priority items are `BUG-05` (runtime dependency chain + redirect sanitizer), `BUG-09` (duplicate state-changing tool calls), `BUG-12` (dev-toolchain advisories) and `BUG-01`/`BUG-06` hardening.
- **Readiness classification: `READY FOR INTERNAL TESTING`** (not staging/production) — rationale, conditions and remediation requirements are in `AEGENTIX_COMPLETE_TEST_REPORT.md` section 11.

## 2. Automated suites (all executed on baseline)

| Suite | Command | Result | Raw log / evidence |
|---|---|---|---|
| Backend lint | `backend\.venv\Scripts\ruff.exe check app tests` | PASS — All checks passed | `.local/qa/backend_ruff.log` |
| Backend tests (pytest, PostgreSQL `aegentix_test`, FakeLLM) | `pytest` via backend venv | **204 passed in 140.66s** | `.local/qa/backend_pytest.log`; `evidence/backend_collected_tests.txt` |
| Frontend format | `npm run format:check` | PASS — exit 0 | `.local/qa/frontend_format_check.log` |
| Frontend typecheck | `npm run typecheck` | PASS — exit 0 | `.local/qa/frontend_typecheck.log` |
| Frontend lint | `npm run lint` | PASS — 0 errors, 8 `react-refresh/only-export-components` warnings | `.local/qa/frontend_lint.log` |
| Frontend unit/component (Vitest) | `npm run test` | **14 files, 79 tests passed** | `.local/qa/frontend_test.log` |
| Frontend mocked E2E (Playwright, desktop Chromium, mocked API) | `npm run test:e2e` | **28 tests in 6 specs passed (1.5m)** | `.local/qa/frontend_e2e.log`; `frontend/e2e/*.spec.ts` |
| Frontend build | `npm run build` | PASS — exit 0 | `.local/qa/frontend_build.log` |
| Python OSV dependency audit | OSV.dev batch query (76 packages) | PASS — 0 matches | `evidence/python_osv_audit.json` |
| Python env consistency | `pip check` | PASS — no broken requirements | `.local/qa/` QA session log |
| npm audit (full) | `npm audit --json` | 22 advisories: 3 critical, 8 high, 9 moderate, 2 low | `evidence/npm_audit_details.txt` |
| npm audit (runtime) | `npm audit --omit=dev --json` | 3 high through `react-router-dom` 6.30.1 (BUG-05) | `evidence/npm_audit_details.txt` |

Collected pytest distribution: admin 14, agent 25, approvals 15, auth 22, seed_demo 5, smoke 1, access_control 12, audit_integrity 5, agent_prompts 7, guardrails 32, llm_provider 9, policy_engine 34, security_helpers 22 (total 204; see `evidence/backend_collected_tests.txt`).

## 3. Live stack execution (native, real PostgreSQL and real local Qwen)

Environment: QA backend on `http://127.0.0.1:8000` against isolated database `aegentix_qa`; Vite dev server `http://localhost:5173` proxying to it; PostgreSQL 17.6 on `127.0.0.1:55432`; Ollama 0.40.19 `qwen3:4b`; CPU-only i3-1215U, 8 GB RAM. The real development database `aegentix` was only read for a snapshot and never modified. Synthetic accounts: `arjun` (ADMIN), `priya` (OPERATOR), `karthik` (VIEWER) plus a registration-test account `qa_temp_viewer`; credentials exist only in gitignored `.local/qa/qa_accounts.json` and are not reproduced in any report or evidence file.

| Live harness | Purpose | Result | Evidence |
|---|---|---|---|
| `live_api_qa.py` | Auth, RBAC, API contracts, DB checks, CSRF/CORS, rate limit, SQLi | 33 checks: **32 PASS, 0 FAIL, 1 NOT IMPLEMENTED** (`AUTH-09`) | `evidence/live_api_qa.json` |
| `db_audit_checks.py` | Timestamptz, uniqueness, idempotency index, triggers, no orphans, Argon2id | **8/8 PASS** (`DB-04`..`DB-10`, `SEC-02`) plus snapshot INFO | `evidence/db_audit_checks.json` |
| `defect_repros.py` | Reproduce DEF-01..DEF-04 | 4 reproduced | `evidence/defect_repros.json` |
| `live_agent_qa.py` | 8 real `qwen3:4b` turns as viewer/operator (search, blocked create, create, search, update, missing record, knowledge, delete pause) | 8 checks: **7 PASS, 1 FAIL** (`LLM-05` → BUG-09/BUG-10); total Qwen wall 1613.47 s in script state; stale RUNNING execution [5] | `evidence/live_agent_qa.json` |
| `verify_restart.py` | Backend restart with `-KeepDb` mid-approval | **PASS**: approval/execution/record persist, pending list intact, 56 checkpoints | `evidence/live_restart_verify.json` |
| `live_ui_qa.mjs` | Live browser desktop flow, admin/operator/viewer | 13 checks: 10 PASS, 3 FAIL; failures were harness expectation issues (CSS-uppercase payload text, stale pending expectation after approval, expected initial 401 filtered later) | `evidence/live_ui_qa.json`; screenshots `ui_*.png` |
| `ui_followup.mjs` | Follow-up: resolved dossiers, pending/completed ledgers, live chat, console/HTTP, mobile viewer 390px, operator/admin error checks, rejection | 13 checks: 12 PASS, 1 raw FAIL (`UI-27` payload text false negative; outcome and DB/API verified REJECTED) | `evidence/ui_followup.json`; `evidence/ui_desktop_*.png`, `evidence/ui_mobile_*.png` |
| `verify_approval.py` | DB/API verification of approved deletion, exactly-once, audit, duplicate 409, IDOR | **9/9 PASS** (`HITL-01`..`HITL-07`, `RBAC-09`) | `evidence/live_approval_verify.json` |
| `verify_rejection.py` | DB/API verification of rejected deletion, no execution, audit, duplicate 409, IDOR | **7/7 checks PASS** as scripted; QA review of the audit list found duplicate `agent_execution_rejected` (`HITL-10`/`AUDIT-06` FAIL → BUG-11) | `evidence/live_rejection_verify.json` |
| `live_extra_qa.py` | Live prompt injection, 6000-char chat, >20000-char chat, chunked >1 MB body | 4 checks: **3 PASS, 1 FAIL** (`SEC-04` → BUG-06) | `evidence/live_extra_qa.json` |
| `redirect_probe.mjs` | 9 redirect payloads through frontend sanitizer + WHATWG URL resolution | 2/9 resolve off-origin (`/\\evil.example/x`, tab-prefixed) → BUG-05 | `evidence/redirect_probe.json` |
| `secret_scan.py` | 2083 tracked files + QA logs scan | 0 real credentials; 2 intentional `jwt_like` test fixtures; 0 QA log findings | `evidence/secret_scan.json` |
| `perf_qa.py` + `aggregate_perf.py` | Health N=200 at 1/5/10 VUs; mixed N=100 at 1/5/10 VUs; resource sampling | All 6 scenarios 100% HTTP 200; detailed metrics in `PERFORMANCE_REPORT.md` | `evidence/performance_qa.json`; `.local/qa/perf/*.json` |
| Live UI review | Manual review of screenshots and resolved pages (admin approve, admin reject, pending/completed ledger, live chat, mobile viewer) | Flows rendered and operated correctly; see `UI` cases | `evidence/ui_desktop_approval_dialog.png`, `ui_desktop_approval_executed.png`, `ui_desktop_approval_resolved.png`, `ui_desktop_approval_rejected.png`, `ui_desktop_execution_pending.png`, `ui_desktop_execution_completed.png`, `ui_desktop_agent_chat_completed.png`, `ui_mobile_*.png` |

All raw scripts live under gitignored `.local/qa/`; curated evidence lives under `docs/testing/evidence/`.

## 4. Live sequence (what actually ran, in order)

1. Read-only snapshot of dev DB and QA DB provisioning (`aegentix_qa` dropped/recreated by QA script only), Alembic head, base seed, synthetic accounts.
2. Existing backend and frontend suites (table in section 2).
3. `live_api_qa.py` against the live backend, then `db_audit_checks.py`, then defect reproduction probes.
4. Live agent runs LLM-01..LLM-04, then LLM-05 which looped on `update_record`; the QA harness terminated/replayed after a shell timeout and the backend was restarted, leaving execution 5 stale `RUNNING` (BUG-10 evidence). LLM-06..LLM-08 ran after re-login; LLM-08 created approval 1 pending.
5. Approval flow: restart persistence check (`verify_restart.py`), admin toggled `delete_record` enabled in UI, reviewed and approved approval 1 in the live browser UI; `verify_approval.py` confirmed soft delete, exactly-once tool row and audit trail.
6. Second deletion request (record 2 → execution 10, approval 2) paused; requester pending ledger and reviewer dossier checked in browser; admin rejected approval 2 in the live UI; `verify_rejection.py` confirmed record active, zero tool executions, 409 on re-decision and the duplicate terminal audit event (BUG-11).
7. Live Qwen chat prompt through the browser UI (execution 9) rendered with tool trace and no page errors.
8. `live_extra_qa.py` security probes; mobile 390px viewer checks; console/HTTP checks for operator/admin/viewer.
9. Performance runs: health 200 requests at 1/5/10 VUs; mixed 100 requests at 1/5/10 VUs with a backend restart (`-KeepDb`) before each mixed scenario to reset the in-memory rate limiter and rotate the JWT secret; scripts re-authenticate each run. A 60-minute system resource sampler recorded 1572 samples (CPU avg 75.1%, RAM avg 92.0%).
10. Evidence aggregation and report generation from a single case catalog.

## 5. Module coverage

| Prefix | Module | Cases | PASS | FAIL | BLOCKED | NOT IMPLEMENTED |
|---|---|---:|---:|---:|---:|---:|
| `AUTH` | Authentication, sessions, CSRF, passwords | 18 | 15 | 2 | 0 | 1 |
| `RBAC` | Role-based access control and ownership | 15 | 15 | 0 | 0 | 0 |
| `DB` | Database schema, migrations, constraints, soft delete | 12 | 12 | 0 | 0 | 0 |
| `CRUD` | Record and knowledge tools / CRUD behavior | 12 | 12 | 0 | 0 | 0 |
| `AGENT` | Agent orchestration, guardrails, failure handling | 15 | 13 | 2 | 0 | 0 |
| `LLM` | Live local Qwen inference turns | 11 | 10 | 1 | 0 | 0 |
| `TOOL` | Tool registry, validation, execution security | 11 | 8 | 3 | 0 | 0 |
| `POLICY` | Deterministic policy and permission engine | 16 | 16 | 0 | 0 | 0 |
| `HITL` | Human-in-the-loop approval lifecycle | 16 | 15 | 1 | 0 | 0 |
| `GRAPH` | LangGraph state, interrupts, resume, checkpoints | 9 | 8 | 1 | 0 | 0 |
| `AUDIT` | Audit events, traceability, append-only, API | 10 | 9 | 1 | 0 | 0 |
| `API` | HTTP contracts, limits, headers, errors | 12 | 12 | 0 | 0 | 0 |
| `UI` | Frontend suites, live browser flows, responsive, theming | 29 | 28 | 1 | 0 | 0 |
| `SEC` | Security audit: injection, secrets, dependencies, config | 18 | 15 | 3 | 0 | 0 |
| `PERF` | API concurrency, LLM latency, resources | 10 | 9 | 1 | 0 | 0 |
| `REL` | Restart persistence, failure recovery, reliability | 9 | 8 | 1 | 0 | 0 |
| `DEP` | Deployment artifacts and environment configuration | 15 | 6 | 5 | 4 | 0 |

Coverage notes:
- Every API route listed in `FEATURE_INVENTORY.md` was exercised by live API scripts and/or backend tests.
- Live browser checks covered ADMIN, OPERATOR and VIEWER roles on desktop plus VIEWER at 390px mobile width.
- Real local-model coverage is 8 curated prompts (read, blocked write, create, search, update loop, missing record, knowledge search, approval pause) plus one live UI chat turn; broader prompt variability was not exhaustively sampled due to CPU-only hardware (each turn 98–394 s, CPU ~90–100%, RAM near 100%).
- Docker/Compose/nginx runtime execution, multi-worker deployments, cross-browser (Firefox/WebKit) and load testing with concurrent LLM calls were not executed (see limitations).

## 6. FAIL cases and defect mapping

| Case | Objective | Actual (baseline) | Evidence |
|---|---|---|---|
| AUTH-11 | Configuration rejects SameSite=None without Secure cookies | accepted=true; samesite=none; secure_effective=false (BUG-04) | defect_repros.json DEF-04; BUG_REGISTER.md BUG-04 |
| AUTH-12 | Password hash rehash detection works and is used at login | valid_hash_needs_rehash=false; garbage_needs_rehash=false; helper unused (BUG-03) | defect_repros.json DEF-03; BUG_REGISTER.md BUG-03 |
| AGENT-09 | Per-tool tool result shape validation rejects malformed output | accepted=true and returned equal (BUG-02) | defect_repros.json DEF-02; BUG_REGISTER.md BUG-02 |
| AGENT-13 | Repeated identical state-changing tool calls within one execution execute at most once | 3 identical update_record rows EXECUTED; execution stuck RUNNING (BUG-09 + BUG-10) | live_agent_qa.json LLM-05; BUG_REGISTER.md BUG-09, BUG-10 |
| LLM-05 | Real Qwen: OPERATOR updates own record once and completes within iteration budget | content updated and title preserved, but 3 identical update_record rows and execution stuck RUNNING (BUG-09, BUG-10) | live_agent_qa.json LLM-05 state.llm05_duplicate_evidence; stale_running=[5] |
| TOOL-06 | Configured TOOL_TIMEOUT_SECONDS bounds tool execution | Setting only exists in config/schemas/endpoint; executor never reads it (BUG-01) | defect_repros.json DEF-01; BUG_REGISTER.md BUG-01 |
| TOOL-07 | Tool result is validated against per-tool expected shape | Only isinstance(dict) check; accepted (BUG-02) | defect_repros.json DEF-02; BUG_REGISTER.md BUG-02 |
| TOOL-08 | Repeated identical tool call in one execution does not re-execute side effect | 3 EXECUTED rows ids 4,5,6 (BUG-09) | live_agent_qa.json state.llm05_duplicate_evidence; BUG_REGISTER.md BUG-09 |
| HITL-10 | Rejected workflow audit records one approval_rejected and exactly one terminal agent_execution_rejected | approval_rejected x1 but agent_execution_rejected x2 (BUG-11); no tool events | live_rejection_verify.json HITL-10; BUG_REGISTER.md BUG-11 |
| GRAPH-09 | Repeated identical state-changing call in one execution is deduped or finalized | 3 calls executed; execution stuck RUNNING then stale (BUG-09, BUG-10) | live_agent_qa.json LLM-05 |
| AUDIT-06 | Rejected workflow records exactly one terminal agent_execution_rejected event | agent_execution_rejected appears twice (BUG-11) | live_rejection_verify.json HITL-10; BUG_REGISTER.md BUG-11 |
| UI-22 | Redirect-after-login sanitizer rejects all off-origin targets (backslash, tab, protocol-relative) | 2/9 resolve off-origin (backslash and tab forms) resolving http://evil.example/x (BUG-05) | redirect_probe.json; BUG_REGISTER.md BUG-05 |
| SEC-04 | Chunked transfer-encoded body over 1 MB is capped with 413 | HTTP 422 VALIDATION_ERROR after buffering; no 413 (BUG-06) | live_extra_qa.json SEC-04; BUG_REGISTER.md BUG-06 |
| SEC-05 | Runtime npm dependency tree is free of high/critical advisories | 3 high via react-router-dom 6.30.1 chain; fix 6.30.6 (BUG-05) | npm_audit_details.txt; BUG_REGISTER.md BUG-05 |
| SEC-17 | Dev/test npm toolchain is free of critical/high advisories | 3 critical and 5 high dev-only advisories beyond runtime (BUG-12) | npm_audit_details.txt; BUG_REGISTER.md BUG-12 |
| PERF-07 | Configured tool timeout prevents long-running tool execution | Setting is exposed but never enforced in executor (BUG-01) | defect_repros.json DEF-01; BUG_REGISTER.md BUG-01 |
| REL-05 | Interrupted RUNNING executions are reconciled on restart | Still RUNNING with completed_at NULL and no failure audit event (BUG-10) | live_agent_qa.json stale_running=[5]; BUG_REGISTER.md BUG-10 |
| DEP-07 | Production runtime dependency tree passes npm audit | 3 high through react-router-dom 6.30.1 (BUG-05) | npm_audit_details.txt |
| DEP-08 | Template .env.example cannot boot stack with known default DB password | Non-empty placeholder accepted verbatim; only JWT secret is length-validated (BUG-07) | .env.example; docker-compose.yml; BUG_REGISTER.md BUG-07 |
| DEP-09 | Dev/test toolchain has no critical/high npm advisories | 3 critical, 8 high total (3 runtime in BUG-05 plus 5 dev high); 19 dev/test advisories (BUG-12) | npm_audit_details.txt |
| DEP-10 | nginx applies full security header set to /assets/ as well as HTML | location /assets/ add_header suppresses server-level headers (BUG-08) | frontend/nginx.conf; BUG_REGISTER.md BUG-08 |
| DEP-11 | Deployment config validates SameSite=None requires Secure | Accepted with secure_effective=false (BUG-04) | defect_repros.json DEF-04 |

Defect details, root causes, remediation and retest plans are in `BUG_REGISTER.md`; security analysis is in `SECURITY_AUDIT_REPORT.md`.

## 7. Test-harness false negatives (raw evidence kept, not product defects)

| Raw check | Raw result | Why it is a harness false negative | Independent verification that passed |
|---|---|---|---|
| `live_ui_qa.json` UI-07 | FAIL — `has_payload=false` | The dossier uses a CSS-uppercased `.eyebrow` label; Playwright `innerText` returns `SEALED PAYLOAD`, while the script matched case-sensitively against `Sealed payload`/payload text. `dialog_warning=true` and `outcome_visible=true` were already true, and the approval executed. | `ui_followup.json` UI-07b (resolved dossier shows sealed payload, hash, executed-once badge, explanation, 0 approve buttons); `ui_desktop_approval_dialog.png`; `live_approval_verify.json` HITL-01..07 |
| `ui_followup.json` UI-27 | FAIL — `has_payload=false` | Same uppercase-label check on the rejected dossier (`YOUR DECISION`). The script recorded `dialog_never_execute=true`, `outcome_visible=true`, `rejected_text=true`. | `ui_desktop_approval_rejected.png`; `live_rejection_verify.json` HITL-08..12 (approval REJECTED, execution REJECTED, record active, 0 tool rows) |
| `live_ui_qa.json` UI-06 | FAIL — `paused_trace=false` | Script ran after approval 1 had already executed execution 8 and still expected the pending UI. | `ui_followup.json` UI-06 on pending execution 10 and UI-06b on completed execution 8 |
| `live_ui_qa.json` UI-10 | FAIL — 2 console errors | Both were the expected `401 /auth/me` on the initial unauthenticated app load before login; router then redirects to `/login`. | `ui_followup.json` UI-10-operator/admin/viewer: `unexpected_console=0`, `page_errors=0`, `unexpected_http=[]` |
| Live UI harness fatal on chat wait | Fatal | The first chat script did not select the intended session in the sidebar. | `ui_followup.json` UI-14: session 9 / execution 9 rendered with `search_knowledge` trace and 0 alerts |
| `verify_rejection.py` HITL-10 | PASS as scripted | The script checked that `approval_rejected` was present and that no execution events ran; it did not assert the terminal event count. QA review of the event list found the duplicate `agent_execution_rejected` (BUG-11). | `TEST_CASES.md` marks `HITL-10` and `AUDIT-06` FAIL against the stricter expected behavior. |

These are documented so the raw JSON files can remain unmodified and auditable; none of them masks a product defect, and each has independent product-level verification.

## 8. Reliability and environment events during QA

- The QA backend was restarted with `.local/qa/reset_qa_backend.ps1` (random JWT secret per start, same `aegentix_qa` DB with `-KeepDb`) for the restart-persistence test and before each mixed performance scenario (to reset the in-memory rate limiter and rotate the signing key).
- A detached backend process inherited a PowerShell pipeline when the reset script was piped to `Out-Null`, which hung the caller; the outer process was killed and the reset script was thereafter invoked directly. This was a QA harness issue, not an application defect.
- The live QA backend's final state (evidence artifact): executions 1–4 and 6–9 COMPLETED/BLOCKED, 5 stale RUNNING (BUG-09/BUG-10 evidence), 8 COMPLETED via approval 1 EXECUTED, 10 REJECTED via approval 2 REJECTED; guardrail blocks as executions 11–14; approval 1 EXECUTED, approval 2 REJECTED.
- Test data created by live QA exists only in `aegentix_qa` (QA accounts, two QA records, approvals, audit rows). The dev DB `aegentix` snapshot: 5 users, 12 records (11 active), 11 knowledge, 6 tools, 22 executions, 148 audit logs, 1 approval (EXECUTED) — unchanged by QA.

## 9. Limitations of this execution

- Docker/Compose/nginx runtime behavior is not verified (`BLOCKED`, Docker absent); reviews are static and `DEP-08`/`DEP-10` defects are static findings.
- `pip-audit` was unavailable in the backend venv; OSV.dev batch API was used instead (76 packages, 0 matches). `npm audit` was available and used directly.
- Real LLM testing used one local model (`qwen3:4b`) with thinking disabled on CPU-only hardware; findings about tool-call repetition and latency are specific to that configuration and representative small-model behavior.
- Concurrency testing targeted HTTP endpoints (max 10 VUs), not concurrent agent/LLM turns (each turn saturates CPU/RAM on this host). Multi-worker correctness of in-memory rate limiting was not tested (documented single-worker limitation).
- Cross-browser E2E was not run (Chromium only). Accessibility was reviewed only through semantic controls, focus-visible styling and labels in the mocked-E2E/live checks, not a formal WCAG audit.
- No destructive/external tests were performed (no penetration test against third parties, no dependency upgrades, no source edits).

## 10. Evidence index

`docs/testing/evidence/` contains: `live_api_qa.json`, `db_audit_checks.json`, `defect_repros.json`, `live_agent_qa.json`, `live_restart_verify.json`, `live_approval_verify.json`, `live_rejection_verify.json`, `live_extra_qa.json`, `live_ui_qa.json`, `ui_followup.json`, `redirect_probe.json`, `secret_scan.json`, `python_osv_audit.json`, `npm_audit_details.txt`, `performance_qa.json`, `backend_collected_tests.txt`, and screenshots `ui_desktop_*.png` / `ui_mobile_*.png`. Raw logs and harness scripts are in gitignored `.local/qa/`.
