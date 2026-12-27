# AEGENTIX Security Audit Report

**Baseline:** commit `c263d9a` (branch `main`), QA date 2026-12-27.
**Scope:** local repository and native QA stack (React/Vite frontend, FastAPI backend, PostgreSQL 17.6, LangGraph, local Ollama `qwen3:4b`). No source code or dependency was changed during QA.
**Method:** manual white-box code review of auth, permissions, middleware, policy engine, tool executor, approval service, audit writer, LLM provider/prompts and frontend auth; execution of 204 backend tests (including security suites), 79 Vitest tests, 28 mocked Playwright tests; live adversarial probes against an isolated `aegentix_qa` database and the real UI; dependency and secret scans. No destructive or third-party testing was performed.

**Severity scale:** `CRITICAL` auth bypass / arbitrary execution / secret exposure; `HIGH` security control failure; `MEDIUM` defense-in-depth gap or misleading control; `LOW` hardening/correctness defect; `INFORMATIONAL` note or documented limitation.

## 1. Security findings

No `CRITICAL` finding was identified. One `HIGH` severity dependency finding (with contextual exploitability assessed as medium), two `MEDIUM` findings, and the remainder low/informational were recorded. All findings are open at baseline; each includes root cause, remediation and retest requirements. Full reproduction details are in `BUG_REGISTER.md`.

| ID | Severity | Area | Finding | Files | Cases | Status |
|---|---|---|---|---|---|---|
| BUG-05 | HIGH (dependency; contextual exploitability MEDIUM) | Frontend dependencies + redirect sanitizer | `react-router-dom` 6.30.1 pulls 3 high runtime advisories (open redirect/XSS/ReDoS); `sanitizeRedirect` accepts backslash/tab-prefixed paths that resolve off-origin | `frontend/package.json`, `frontend/package-lock.json`, `frontend/src/pages/LoginPage.tsx` | SEC-05, DEP-07, UI-22 | OPEN |
| BUG-09 | MEDIUM | Agent/tool execution | Repeated identical state-changing tool calls across iterations execute each time (no per-execution dedupe); live Qwen executed `update_record` 3 times | `backend/app/agents/graph.py` (~848–857), `backend/app/agents/prompts.py` | LLM-05, AGENT-13, GRAPH-09, TOOL-08 | OPEN |
| BUG-12 | MEDIUM (dev/test tooling only) | Frontend dev dependencies | 19 non-runtime npm advisories (3 critical, 5 high, 9 moderate, 2 low) in vitest/vite/tinypool, Playwright, jsdom, postcss, eslint tooling | `frontend/package-lock.json` | SEC-17, DEP-09 | OPEN |
| BUG-01 | MEDIUM | Tool/config enforcement | `TOOL_TIMEOUT_SECONDS` exposed in settings/UI but never enforced by executor | `backend/app/tools/executor.py` (~150–165), `backend/app/core/config.py` | TOOL-06, PERF-07 | OPEN |
| BUG-06 | LOW | Body-size hardening | 1 MB request-body cap enforced only from `Content-Length`; chunked >1.2 MB body bypasses 413 and is buffered/parsed | `backend/app/core/middleware.py` (~68–82) | SEC-04 | OPEN |
| BUG-04 | LOW | Cookie configuration | `COOKIE_SAMESITE=none` accepted while effective `Secure` is false; validator is a no-op | `backend/app/core/config.py` (~92–96) | AUTH-11, DEP-11 | OPEN |
| BUG-07 | LOW | Deployment template | `.env.example` ships non-empty `POSTGRES_PASSWORD` accepted verbatim by Compose; only JWT secret is length-validated | `.env.example`, `docker-compose.yml` | DEP-08 | OPEN |
| BUG-10 | LOW (reliability) | Agent execution lifecycle | Interrupted `RUNNING` executions are never reconciled on restart; no failure audit event | `backend/app/services/agent_service.py`, startup path | REL-05, LLM-05 | OPEN |
| BUG-11 | LOW (audit quality) | Audit | Rejecting an approval writes `agent_execution_rejected` twice for one execution | `backend/app/services/approval_service.py` (~483–497), `backend/app/services/agent_service.py` (~294–322) | HITL-10, AUDIT-06 | OPEN |
| BUG-03 | LOW | Password helpers | `needs_rehash()` always returns `False` and is never called; hashes are not upgraded when Argon2 parameters change | `backend/app/core/security.py` (~34–39) | AUTH-12 | OPEN |
| BUG-02 | LOW | Output validation | `validate_tool_result_for_display` checks only `isinstance(dict)`; no per-tool result schema | `backend/app/guardrails/output_validator.py` (~52–56) | AGENT-09, TOOL-07 | OPEN |
| BUG-08 | INFORMATIONAL | Reverse proxy | nginx `location /assets/` `add_header` suppresses server-level CSP/Referrer-Policy/Permissions-Policy/X-Frame-Options on static assets | `frontend/nginx.conf` (~55–69) | DEP-10 | OPEN |

### 1.1 Finding details

#### BUG-05 — Runtime router advisories + redirect sanitizer gap (HIGH dependency / MEDIUM exploitability)
- **Files:** `frontend/package.json` / `package-lock.json` (`react-router-dom` 6.30.1, `react-router`, `@remix-run/router`); `frontend/src/pages/LoginPage.tsx` (`sanitizeRedirect`).
- **Reproduction:** `npm audit --omit=dev --json` reports 3 high advisories (GHSA-2w69-qvjg-hvjx, GHSA-wrjc-x8rr-h8h6 and related redirect/XSS advisories, ReDoS in `matchPath`/`matchRoutes`). `redirect_probe.mjs` feeds 9 payloads into the sanitizer; `//evil.example/x`, `https://evil.example/x`, `/login`, `/register?x=1` are rewritten to `/`, but `/\\evil.example/x` and `/<tab>/evil.example/x` pass unchanged and WHATWG URL resolution yields `http://evil.example/x` (**2/9 off-origin**).
- **Impact:** The runtime bundle ships known high-severity router advisories. If attacker-controlled data reaches router links/navigation or the `state.from` redirect target, a freshly authenticated user can be redirected off-origin (phishing/XSS class); ReDoS requires attacker-driven route matching. No live end-to-end external redirect was demonstrated in the QA browser flow because `state.from` normally comes from in-app `<Navigate state={{from: location}}>`.
- **Root cause:** Unpatched 6.30.1 lockfile; hand-written sanitizer only checks prefix strings and does not normalize backslashes, control characters or resolved origin.
- **Remediation:** Upgrade `react-router-dom` to 6.30.6 or later patched release and re-audit; rewrite `sanitizeRedirect` to allow only paths starting with a single `/`, reject `\\`, `%5c`, control chars and non-ASCII whitespace, and verify `new URL(path, window.location.origin).origin === window.location.origin`; add Vitest cases for all 9 probe payloads. Upgrade dev toolchain separately (see BUG-12).
- **Retest:** `npm audit --omit=dev` 0 high/critical; redirect probe 9/9 same-origin; Vitest/Playwright/build/typecheck green. **Status: OPEN — retest not executed (no fix applied).**

#### BUG-09 — Repeated state-changing tool calls re-execute (MEDIUM)
- **Files:** `backend/app/agents/graph.py` (idempotency key `execution:{id}:iteration:{iteration}` ~848–857), `backend/app/agents/prompts.py` (stop-rule ~144–155).
- **Reproduction:** Live Qwen turn "Update record 1 with content Updated by Priya during live QA." (execution 5) produced three `tool_executions` rows ids 4, 5, 6, all `update_record` with identical arguments, all `EXECUTED`; record mutated each time and the execution ended stuck `RUNNING` in the QA run. Evidence: `evidence/live_agent_qa.json` (`state.llm05_duplicate_evidence`). Deterministic FakeLLM tests do not cover a model repeating the same call across iterations.
- **Impact:** Duplicate records (if the looped call is `create_record`), repeated updates, wasted CPU inference and iteration-budget exhaustion; deletes remain protected by the approval gate. Combined with BUG-10, the execution stays `RUNNING` indefinitely.
- **Root cause:** Idempotency scope is the graph step, not the logical tool invocation; prompt instruction "never repeat a tool call" is advisory and can be ignored by small models.
- **Remediation:** Before executing a side-effect tool, check prior completed steps/tool rows for the same canonical `(tool_name, arguments_hash)` and return the cached result with an `ALREADY_EXECUTED` note instead of executing again; optionally force finalization after one successful state-changing tool call. Add FakeLLM regression tests for repeated `create_record` and `update_record` (assert one row/side effect).
- **Retest:** New pytest loop tests; live Qwen update prompt completes with one `tool_executions` row and COMPLETED. **Status: OPEN.**

#### BUG-12 — Dev/test npm toolchain advisories (MEDIUM, non-runtime)
- **Files:** `frontend/package-lock.json` (vitest/tinypool/vite/esbuild chain, `@playwright/test`/playwright, jsdom/parse5, postcss, eslint/typescript-eslint/minimatch).
- **Reproduction:** `npm audit --json` = 22 advisories (3 critical, 8 high, 9 moderate, 2 low). Removing the 3 runtime `react-router-dom` high findings leaves 19 dev/test advisories: 3 critical, 5 high, 9 moderate, 2 low; `npm audit --omit=dev` excludes them all.
- **Impact:** Supply-chain risk to developers running tests/build tooling or exposing the Vite dev server (prototype-pollution-to-RCE class in tinypool via vitest, esbuild dev-server request issues, ReDoS/DoS in tooling). Not shipped in the production static bundle; loopback binding reduces exposure.
- **Root cause:** Stale lockfile from initial scaffold.
- **Remediation:** Dependency-maintenance change to upgrade `vitest` 2.1.9, `vite` 5.4.21, `@playwright/test` 1.66.1, `postcss` 8.5.35, `eslint` 9.39.5, `typescript-eslint` 8.77.0, evaluate `jsdom` 29.1.1 (semver-major); re-run audit and all frontend gates. Alternatively record a time-bound risk acceptance.
- **Retest:** `npm audit --json` has 0 critical/high or only documented exceptions; Vitest/Playwright/build/lint/typecheck pass. **Status: OPEN.**

#### BUG-01 — Tool timeout advertised but unenforced (MEDIUM)
- **Files:** `backend/app/tools/executor.py::_run_tool_in_savepoint` (~150–165); setting in `backend/app/core/config.py`, `backend/app/schemas/settings.py`, `backend/app/api/v1/endpoints/settings.py`.
- **Reproduction:** `defect_repros.json` DEF-01: grep for `tool_timeout_seconds` finds only config/schema/settings-endpoint; executor calls `tool.run(ctx, validated_args)` directly with no timeout/lock_timeout/statement_timeout; `GET /settings` and Settings UI display "Tool timeout 10 s".
- **Impact:** Operators rely on a control that does not exist. Current six tools are short in-process DB operations, so immediate exploitability is low; future external/slow tools could hang a request/worker indefinitely.
- **Root cause:** Setting never wired into execution boundary.
- **Remediation:** Apply per-transaction PostgreSQL `statement_timeout`/`lock_timeout` (savepoint rollback preserved) and/or bounded execution for future I/O tools; map timeout to a `TOOL_TIMEOUT` error/audit event; add a lock-contention test that proves failure within the configured limit.
- **Retest:** Lock-based pytest asserts timeout failure + rollback; UI label matches enforced behavior. **Status: OPEN.**

#### BUG-06 — Chunked body bypasses 1 MB cap (LOW)
- **Files:** `backend/app/core/middleware.py` (~68–82).
- **Reproduction:** `live_extra_qa.json` SEC-04: `POST /auth/login` with `Transfer-Encoding: chunked`, no `Content-Length`, ~1.2 MB body → HTTP 422 `VALIDATION_ERROR` after body buffering instead of HTTP 413 `PAYLOAD_TOO_LARGE`. The header-based 1 MB test (API-02) passes.
- **Impact:** Unauthenticated clients can force backend buffering up to server/proxy limits, weakening the anti-DoS cap. Behind the Compose nginx (`client_max_body_size 2m`) exposure is bounded to ~2 MB; direct backend exposure (native dev port 8000) is bounded only by uvicorn memory.
- **Root cause:** Cap trusts only the optional `Content-Length` header.
- **Remediation:** ASGI receive-wrapper counting bytes, aborting with 413 once >1 MB regardless of framing; keep header fast-path; add chunked-generator test.
- **Retest:** Chunked >1 MB returns structured 413; existing Content-Length 413 test still passes. **Status: OPEN.**

#### BUG-04 — SameSite=None accepted without Secure (LOW)
- **Files:** `backend/app/core/config.py` (~92–96); cookie setter in `backend/app/api/v1/endpoints/auth.py`.
- **Reproduction:** `defect_repros.json` DEF-04: settings with `cookie_samesite=none`, `cookie_secure=false`, non-production → accepted, `secure_effective=false`, `samesite=none`.
- **Impact:** Misconfiguration foot-gun for cross-site deployments over HTTP: browsers drop `SameSite=None` cookies lacking `Secure`, breaking login/CSRF. Default local config (`lax`/`strict`) and production (`Secure` forced) are unaffected.
- **Root cause:** Field validator returns value in all branches; no combination check with `cookie_secure_effective`.
- **Remediation:** `model_validator(mode="after")` raising when `cookie_samesite == "none"` and not `cookie_secure_effective`; tests for production/non-production combinations.
- **Retest:** Settings unit tests reject insecure `none`; production accepted. **Status: OPEN.**

#### BUG-07 — `.env.example` placeholder DB password accepted (LOW)
- **Files:** `.env.example` (lines 12–26), `docker-compose.yml` (18–20, 40).
- **Reproduction:** Static review: `POSTGRES_PASSWORD=change-me-local-db-password` with matching `DATABASE_URL`; Compose interpolation `${POSTGRES_PASSWORD:?...}` accepts any non-empty value. By contrast `JWT_SECRET_KEY=change-me` is rejected by Settings length validation.
- **Impact:** A user copying `.env.example` unchanged can start Postgres/backend with a publicly known DB password. Default Compose binds ports to `127.0.0.1`, limiting exposure; risk rises if bindings are changed/exposed without editing secrets.
- **Root cause:** Known placeholder passes non-empty interpolation check.
- **Remediation:** Leave `POSTGRES_PASSWORD=` blank so Compose fails fast, or reject the placeholder at backend/entrypoint startup; README/Compose comments keep secret-generation guidance.
- **Retest:** `docker compose config`/startup fails on unedited `.env` once Docker is available; edited values succeed (currently runtime retest BLOCKED — Docker unavailable). **Status: OPEN.**

#### BUG-10 — Stale RUNNING executions after interruption (LOW, reliability)
- **Files:** `backend/app/services/agent_service.py` (execution lifecycle/startup); LangGraph checkpointer integration.
- **Reproduction:** During live LLM-05 the QA backend process was terminated mid-turn and restarted with `-KeepDb`; execution 5 remained `RUNNING` with `completed_at NULL`, no error code/audit failure event, indefinitely (`live_agent_qa.json` → `stale_running_executions=[5]`).
- **Impact:** Misleading "Running" history/session state and missing failure audit for interrupted turns; no direct data corruption. On CPU-only deployments long turns increase the chance of deploy/restart interruptions.
- **Root cause:** No startup reconciliation/lease for in-flight executions; graph runs inline with the request.
- **Remediation:** On startup mark `RUNNING` executions started before process boot (or older than threshold) as `FAILED`/`EXECUTION_INTERRUPTED`, mark in-progress `tool_executions` `FAILED`, write audit events; add test inserting a stale row before startup.
- **Retest:** Restart test shows execution becomes FAILED with audit event while pending approvals still survive. **Status: OPEN.**

#### BUG-11 — Duplicate rejection terminal audit event (LOW, audit quality)
- **Files:** `backend/app/services/approval_service.py::reject_request` (~483–497), `backend/app/services/agent_service.py::finalize_result` (~294–322, `_TERMINAL_AUDIT`).
- **Reproduction:** `live_rejection_verify.json` HITL-10: audit events for execution 10 = `agent_execution_started`, `policy_decision`, `approval_requested`, `approval_rejected`, `agent_execution_rejected`, `agent_execution_rejected` (two terminal rows).
- **Impact:** Duplicate rejection counts in audit queries/SIEM aggregation; no authorization or state-integrity impact (tool rows 0, record active, execution REJECTED).
- **Root cause:** Rejection transaction records terminal event before resume for safety; resumed finalize writes it again unconditionally.
- **Remediation:** Skip the terminal audit write in `finalize_result` when the execution already reached that terminal status, or make the rejection terminal audit idempotent; add pytest count assertion including resume-failure case.
- **Retest:** Rejected execution has exactly one `approval_rejected` and one `agent_execution_rejected`; existing rejection tests pass. **Status: OPEN.**

#### BUG-03 — `needs_rehash()` no-op and unused (LOW)
- **Files:** `backend/app/core/security.py` (~34–39).
- **Reproduction:** `defect_repros.json` DEF-03: `needs_rehash(valid_hash)` and `needs_rehash(garbage)` both return `False` because it calls `verify_and_update("", hash)`.
- **Impact:** Existing hashes are valid Argon2id; no immediate weakness. Future Argon2 parameter upgrades would not migrate users; dead helper misleads reviewers.
- **Root cause:** Wrong API usage and no login wiring.
- **Remediation:** Remove helper and test, or call `verify_and_update(password, stored_hash)` after successful login verification and persist the upgraded hash (without logging it); test old-parameter hash → upgrade.
- **Retest:** Unit test detects outdated hash and login persists upgraded hash; garbage returns False without raising. **Status: OPEN.**

#### BUG-02 — Tool result validation only checks dict (LOW)
- **Files:** `backend/app/guardrails/output_validator.py` (~52–56).
- **Reproduction:** `defect_repros.json` DEF-02: `validate_tool_result_for_display("get_record_details", {"totally": "wrong-shape", "record_id": -999})` returns the dict unchanged.
- **Impact:** First-party tools currently return consistent shapes, so no live exploit; a buggy/future tool could pass malformed data to the model/UI without a fail-closed guardrail.
- **Root cause:** No per-tool Pydantic result models/dispatch.
- **Remediation:** Define result models per tool and validate by `tool_name`; emit `INVALID_TOOL_RESULT` on mismatch; add negative tests per tool.
- **Retest:** Wrong-shape results are rejected with rollback/audit. **Status: OPEN.**

#### BUG-08 — nginx asset location drops security headers (INFORMATIONAL)
- **Files:** `frontend/nginx.conf` (~26–30, 55–69).
- **Reproduction:** Static review: `location /assets/` declares its own `add_header Cache-Control`/`X-Content-Type-Options`; nginx `add_header` inheritance rules suppress server-level CSP, Referrer-Policy, Permissions-Policy and X-Frame-Options for those responses.
- **Impact:** Very low: HTML documents retain full CSP; hashed JS/CSS/font responses are immutable with correct MIME and `nosniff`. Defense-in-depth header consistency gap on static assets.
- **Root cause:** nginx header inheritance semantics.
- **Remediation:** Include shared security-header snippet in every location or repeat headers in `/assets/`.
- **Retest:** `curl -I` an asset from nginx container shows full header set (runtime retest BLOCKED — Docker unavailable). **Status: OPEN.**

### 1.2 Documented limitations (not defects)
| Ref | Limitation | Risk assessment |
|---|---|---|
| LIM-01 / AUTH-09 | Stateless JWT: logout clears cookies but a captured token remains valid until expiry (default 30 min); no refresh/revocation list | Low residual risk with short expiry + TLS in deployment; server-side `jti` denylist/refresh rotation recommended for higher assurance. Marked `NOT IMPLEMENTED`. |
| LIM-02 | Rate limiter and runtime locks are in-memory per process; documented single-worker deployment | Multi-worker would multiply effective limits; use Redis/shared store before scaling out. |
| LIM-03 | Prompt-injection guard is heuristic normalization + regex blocklist; defense-in-depth with deterministic policy engine | Bypass of the heuristic cannot authorize a tool: policy, ownership and approval remain deterministic. |
| LIM-04 | No MFA, password reset or self-service profile editing | Acceptable for initial internal release scope; required for broader production. |
| LIM-05 | Only Ollama provider implemented; agent turns synchronous/non-streaming | Long CPU-only turns (98–394 s) hold requests open; deploy GPU/stronger host or add streaming/background jobs. |
| LIM-06 | Development defaults use HTTP; HSTS absent | Deploy behind TLS terminator; production config forces `Secure` cookies. |
| LIM-07 | Docker/Compose/nginx runtime unverified (Docker absent) | Static review only; run container smoke tests before relying on it. |
| LIM-08 | Audit log retention unbounded; append-only prevents tampering but not disk growth | Add retention/archival policy. |
| LIM-09 | Soft delete only, no physical purge/GDPR workflow | Document data lifecycle; add purge job if required. |
| LIM-10 | No response streaming | UX/latency limitation; see PERFORMANCE_REPORT. |

## 2. Verified security controls

| Control | Verification | Result |
|---|---|---|
| Password hashing | DB check `SEC-02` (4/4 Argon2id), 22 security-helper unit tests, live `AUTH-03/13` | PASS — generic 401s, salted Argon2id, no hash exposure; rehash helper defect BUG-03 |
| Session transport | Live `AUTH-06/07`, UI-01: HttpOnly `aegentix_access_token`, readable CSRF companion, zero Web Storage tokens | PASS — strict algorithm/signature/type/exp checks; expired/tampered/alg-none rejected |
| CSRF/Origin | Live `AUTH-08`, backend CSRF tests, UI sign-out | PASS — cookie-auth unsafe requests need allowed Origin + matching `X-CSRF-Token` |
| Rate limiting | Live `AUTH-10`: 429 + `Retry-After` on auth threshold; single-worker limitation | PASS (single worker) |
| RBAC | Live `RBAC-01..08`, UI role flows, 204-test suite | PASS — backend authority; UI hides/denies but is not the boundary |
| Ownership isolation | Live IDOR checks `RBAC-09/10` (ADMIN and VIEWER get 404 on Priya's executions), backend security suite | PASS — no admin ownership bypass |
| SQL injection | Live `SEC-01` login/filter/pagination payloads inert; SQLAlchemy parameterized queries; no raw SQL concatenation found | PASS |
| Prompt injection | Live `SEC-03` blocked pre-LLM in ~0.04 s; 32 guardrail + 7 prompt + policy tests; system prompts server-side | PASS as defense-in-depth; heuristic limitation documented (LIM-03) |
| Policy engine | 34 policy unit tests; live LLM-01..08; deny-by-default for unknown/disabled/critical tools; strict Pydantic args | PASS |
| Human approval | 15 approval tests; live approve/reject flows; duplicate decisions 409; exactly-once tool row; self-approval excluded; expiry/tamper covered | PASS — duplicate rejection audit event BUG-11 |
| Tool execution | Independent reauthorization, savepoint rollback, unique idempotency key, structured errors; live tool traces | PASS — replay/dedupe defect BUG-09, result-shape BUG-02, timeout BUG-01 |
| Audit integrity | Live `AUDIT-01` + DB-07 triggers block UPDATE/DELETE/TRUNCATE; live event capture; redaction + DB scan clean | PASS — duplicate rejection event BUG-11 |
| Input limits | Live API-02/06/07/08, guardrail tests | PASS — chunked framing gap BUG-06 |
| Headers/CORS | Live API-04/05: `nosniff`, frame-options, referrer, permissions, CORP, no-store on auth, explicit origin allowlist with credentials | PASS — nginx asset-header gap BUG-08 |
| Secrets in repo/logs | `secret_scan.py`: 2083 tracked files, 0 real credentials, only 2 intentional `jwt_like` test fixtures; 0 findings in QA logs/evidence | PASS — `.env` ignored; `.env.example` placeholder issues BUG-07 |
| Output handling | No `dangerouslySetInnerHTML`; markdown/plain rendering; structured error envelopes without stack traces | PASS (source review + live checks) |

## 3. Dependency and secret scans

### 3.1 npm
`npm audit --json` summary in `evidence/npm_audit_details.txt`: `{critical: 3, high: 8, moderate: 9, low: 2, total: 22}`.
- Runtime (`--omit=dev`): 3 high via `react-router-dom` 6.30.1 → `@remix-run/router`/`react-router` chain; fix available 6.30.6 (BUG-05).
- Dev/test/build: 19 advisories (3 critical, 5 high, 9 moderate, 2 low) in `vitest`/`tinypool`/`vite`/`esbuild`, `@playwright/test`/`playwright`, `jsdom`/`parse5`, `postcss`, `eslint`/`@eslint/plugin-kit`, `@typescript-eslint`/`minimatch` (BUG-12). `npm audit --omit=dev` excludes them.

### 3.2 Python
- `pip-audit` is not installed in the backend virtual environment; OSV.dev batch API was queried for 76 installed packages (`evidence/python_osv_audit.json`): **0 matching advisories**.
- `pip check`: no broken requirements.

### 3.3 Secret scan
`evidence/secret_scan.json`: 2083 files scanned; tracked tree findings are 2 pattern hits (`jwt_like`) in `backend/tests/security/test_access_control.py:349` and `backend/tests/unit/test_guardrails.py:93` — intentional synthetic fixtures, not credentials. `qa_log_findings=[]`. No passwords, cookies or JWTs are printed by QA scripts or stored in evidence. Synthetic QA credentials exist only in gitignored `.local/qa/qa_accounts.json`.

## 4. Deployment configuration review

- `docker-compose.yml`: ports bound to `127.0.0.1`, Postgres healthcheck, backend dependency/healthcheck, named data volume, env interpolation with `:?` checks. Runtime convergence could not be executed (Docker absent → `DEP-01..04` BLOCKED).
- `.env.example`: complete variable list, placeholder JWT secret (length-rejected), placeholder DB password (BUG-07 gap), `COOKIE_SECURE`/`COOKIE_SAMESITE` guidance.
- `frontend/nginx.conf`: SPA fallback, `/api` proxy, CSP/Referrer-Policy/Permissions-Policy/X-Frame-Options at server level, `X-Content-Type-Options` + immutable cache on assets — asset-location inheritance gap BUG-08.
- Backend `Settings`: production forces `cookie_secure_effective=true` and requires a long JWT secret; cookie `SameSite=None` combination gap BUG-04.

## 5. Residual risk and recommendations (priority order)

1. **Before any staging/shared environment:** upgrade `react-router-dom` to ≥6.30.6 and harden `sanitizeRedirect` (BUG-05); remediate BUG-09 duplicate side effects and add loop tests; run a dependency-maintenance pass for dev tooling (BUG-12).
2. **Before relying on operational controls:** enforce `TOOL_TIMEOUT_SECONDS` (BUG-01), add streaming body cap (BUG-06), add startup reconciliation for interrupted executions (BUG-10).
3. **Hardening:** fix cookie config validator (BUG-04), blank `.env.example` DB password (BUG-07), dedupe rejection audit event (BUG-11), fix/remove `needs_rehash` (BUG-03), per-tool result schemas (BUG-02), nginx asset headers (BUG-08).
4. **Deployment prerequisites:** run the Docker/Compose/nginx smoke tests in an environment with Docker; terminate TLS and enable HSTS at the edge; use a shared store for rate limiting before scaling workers; add audit retention.
5. **Assurance gaps to close:** independent penetration test, MFA/password-reset decision, formal access review, dependency monitoring in CI.

## 6. Retest status

No source or dependency remediation was applied in this QA cycle (baseline-preservation policy), so no finding has been regression-retested after a fix. Each finding's retest plan is defined in section 1 and `BUG_REGISTER.md`. Baseline automated security suites passed (204 backend tests including guardrails, access control, audit integrity; 79 Vitest; 28 Playwright). After remediation, rerun: backend pytest + Ruff, all frontend gates, `live_api_qa.py`, `live_agent_qa.py` (at least LLM-05 and LLM-08), approval/rejection verification scripts, `live_extra_qa.py`, `redirect_probe.mjs`, `npm audit`, OSV query, and secret scan.
