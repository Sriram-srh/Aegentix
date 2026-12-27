# AEGENTIX Bug Register

**Baseline:** commit `c263d9a` (branch `main`).
**QA policy:** no production source code or dependencies were modified during this cycle. Every defect below was reproduced against the baseline commit and is recorded with file-level root cause, impact, remediation and a concrete retest plan. Status is `OPEN` unless stated otherwise.

**Severity scale:** `CRITICAL` (auth bypass, arbitrary execution, secret exposure), `HIGH` (security control failure or core workflow break), `MEDIUM` (defense-in-depth gap / misleading control / partial DoS), `LOW` (correctness/hardening defect with limited impact), `INFORMATIONAL` (hardening note or documented limitation).

## 1. Defect summary

| Bug ID | Severity | Area | Summary | Source | Status |
|---|---|---|---|---|---|
| BUG-01 | MEDIUM | Tools / Config | `TOOL_TIMEOUT_SECONDS` is advertised in settings but never enforced by the executor | DEF-01 | OPEN |
| BUG-02 | LOW | Guardrails | `validate_tool_result_for_display` only checks `isinstance(result, dict)`; per-tool result shapes are not validated | DEF-02 | OPEN |
| BUG-03 | LOW | Authentication helpers | `needs_rehash()` always returns `False` (and is unused), so password hashes are never upgraded | DEF-03 | OPEN |
| BUG-04 | LOW | Configuration | `COOKIE_SAMESITE=none` is accepted while cookies are not `Secure`; the validator is a no-op | DEF-04 | OPEN |
| BUG-05 | HIGH (dependency) | Frontend dependencies | `react-router-dom` 6.30.1 pulls three high-severity runtime advisories (open redirect / XSS / ReDoS); fix 6.30.6 | SEC-05 / DEP-09 | OPEN |
| BUG-06 | LOW | API hardening | 1 MB request-body cap is enforced only from the `Content-Length` header; a chunked body bypasses the 413 | SEC-04 | OPEN |
| BUG-07 | LOW | Deployment config | `.env.example` ships a non-empty placeholder `POSTGRES_PASSWORD` that Compose accepts unchanged (unlike `JWT_SECRET_KEY`, which is length-validated) | DEP-08 | OPEN |
| BUG-08 | INFORMATIONAL | Deployment config | nginx `/assets/` location redeclares `add_header`, dropping server-level CSP / Referrer-Policy / Permissions-Policy on static asset responses | DEP-10 | OPEN |
| BUG-09 | MEDIUM | Agent orchestration | Repeated identical state-changing tool calls in successive iterations execute every time (no execution-level dedupe); live Qwen looped three identical `update_record` calls | LLM-05 / AGENT-13 | OPEN |
| BUG-10 | LOW | Reliability | No startup reconciliation of executions left `RUNNING` by a backend/process interruption; execution 5 remained `RUNNING` indefinitely with no failure audit event | REL-07 / LLM-05 | OPEN |
| BUG-11 | LOW | Audit | Rejecting an approval writes `agent_execution_rejected` twice for the same execution (approval transaction + resumed-workflow finalize) | HITL-10 / AUDIT-06 | OPEN |
| BUG-12 | MEDIUM (dev/test tooling only) | Frontend toolchain dependencies | 19 non-runtime npm advisories (3 critical in `tinypool`/`vite` chain, 5 high, 9 moderate, 2 low) in dev/test/build packages; fixable via semver-compatible or major dev upgrades | DEP-09 | OPEN |

**Documented limitations (not counted as defects):** stateless JWT with no server-side logout revocation (`AUTH-09`, `LIM-01`), in-memory single-worker rate limiter (`LIM-02`), heuristic prompt-injection detection (`LIM-03`), no MFA / password reset (`LIM-04`), Ollama-only provider (`LIM-05`), HTTP development defaults with no HSTS (`LIM-06`), Docker stack not executable in this environment (`LIM-07`), unbounded audit-log retention (`LIM-08`), soft delete only (`LIM-09`), no streaming agent responses (`LIM-10`).

## 2. Defect details

### BUG-01 — Tool timeout setting is not enforced (DEF-01)

- **Severity:** MEDIUM
- **Area / cases:** `TOOL-06`, `API-09`, `PERF-07`
- **Description:** `Settings.tool_timeout_seconds` (default 10 s, range 1–120) is defined, returned by `GET /api/v1/settings`, documented in `.env.example`, and displayed on the Settings page ("Tool timeout 10 s"). No code reads it to bound tool execution.
- **Evidence:** `docs/testing/evidence/defect_repros.json` (`DEF-01` greps all `tool_timeout_seconds` occurrences: only `backend/app/core/config.py`, `backend/app/schemas/settings.py`, `backend/app/api/v1/endpoints/settings.py`). `backend/app/tools/executor.py::_run_tool_in_savepoint` calls `tool.run(ctx, validated_args)` directly with no timeout, signal, thread or statement-timeout wrapper.
- **Reproduction:** Static/regex probe from `defect_repros.json`; confirmed by reading `_run_tool_in_savepoint` (no timeout primitive) and by the settings endpoint exposing the value.
- **Expected:** A tool call exceeding `TOOL_TIMEOUT_SECONDS` is aborted, the tool execution is marked `FAILED` with a timeout error code, the savepoint is rolled back, and an audit event records the failure.
- **Actual:** Tool runtime is bounded only by the database/request lifecycle and the model HTTP timeout; the configured value has no effect.
- **Impact:** An operator cannot rely on the advertised timeout to cap slow tool calls (e.g., lock waits or future external tools). Today all six tools are short in-process database operations, so immediate exploitability is low; the control is misleading and will matter as tools are added.
- **Root cause:** `backend/app/tools/executor.py` (`_run_tool_in_savepoint`, lines ~150–165) never uses `settings.tool_timeout_seconds`. Because tools share the SQLAlchemy session synchronously, naive `asyncio.wait_for` cannot cancel a blocked DB call safely.
- **Remediation:** Enforce the limit at the DB/tool boundary: set a per-transaction PostgreSQL `statement_timeout`/`lock_timeout` from `tool_timeout_seconds` (with savepoint rollback) for DB-backed tools, and/or run future I/O tools with a bounded future; map timeouts to a dedicated `TOOL_TIMEOUT` error and audit event; add a test with a deliberately slow tool/lock.
- **Retest plan:** Unit/integration test that acquires a row lock in another session and asserts the tool fails within ~`tool_timeout_seconds` with savepoint rollback; settings/UI label verified against enforced behavior.
- **Status:** OPEN (not fixed in QA cycle).

### BUG-02 — Tool result validation accepts any dictionary (DEF-02)

- **Severity:** LOW
- **Area / cases:** `AGENT-09`, `TOOL-07`
- **Description:** `validate_tool_result_for_display(tool_name, result)` only verifies `isinstance(result, dict)` and returns it unchanged; `tool_name` is unused. It does not validate expected keys/types per tool (e.g., `get_record_details` must return record fields, `search_records` a `records` list).
- **Evidence:** `docs/testing/evidence/defect_repros.json` (`DEF-02`: `get_record_details` with `{"totally": "wrong-shape", "record_id": -999}` is accepted and returned equal). Source: `backend/app/guardrails/output_validator.py` lines ~52–56.
- **Expected:** Per-tool result schema validation fails closed on malformed tool output before the result is persisted/displayed to the model.
- **Actual:** Arbitrary dict shapes pass validation.
- **Impact:** Tool implementations are trusted to return correct shapes; a buggy/future tool could feed malformed data to the model and API clients without a guardrail. No current exploit was found — all six first-party tools return consistent shapes.
- **Root cause:** `validate_tool_result_for_display` lacks per-tool models/dispatch; only the base dict check exists.
- **Remediation:** Define per-tool Pydantic result models in each tool implementation and dispatch validation by `tool_name`; raise/record `INVALID_TOOL_RESULT` on mismatch; add negative tests per tool.
- **Retest plan:** Extend `backend/tests/unit/test_guardrails.py::TestOutputValidator::test_tool_result_must_be_dict` with wrong-shape cases per tool and verify `INVALID_TOOL_RESULT` handling/rollback.
- **Status:** OPEN.

### BUG-03 — `needs_rehash` is a no-op and unused (DEF-03)

- **Severity:** LOW
- **Area / cases:** `AUTH-12`, `SEC-02`
- **Description:** `needs_rehash(password_hash)` calls `_password_hash.verify_and_update("", password_hash)[1]`, which returns `None`/falsy for both valid and garbage hashes, so it always returns `False`. No login/auth flow calls it, so hashes are never rehashed when Argon2 parameters change.
- **Evidence:** `docs/testing/evidence/defect_repros.json` (`DEF-03`: `valid_hash_needs_rehash=false`, `garbage_needs_rehash=false`). Source: `backend/app/core/security.py` lines ~34–39.
- **Expected:** Hash upgrade detection signals when a stored hash uses outdated parameters and login transparently rehashes the verified password.
- **Actual:** Always `False`; function unused. Existing hashes are all valid Argon2id (DB check SEC-02 passed), so no immediate security weakness.
- **Impact:** Future Argon2 parameter upgrades would not migrate existing users; dead code misleads reviewers/testing (existing test only asserts it never raises).
- **Root cause:** Wrong API usage (`verify_and_update` against an empty password) plus no wiring into login.
- **Remediation:** Either remove the helper and its test, or implement correctly during login: after `verify_password` succeeds, call `verify_and_update(password, stored_hash)` and persist the updated hash (audited without logging the hash/password); test with a valid hash producing an updated hash when parameters differ.
- **Retest plan:** Unit test with known old-parameter Argon2 hash asserts `needs_rehash=True` and login stores the new hash; garbage hash returns `False` without raising.
- **Status:** OPEN.

### BUG-04 — `SameSite=None` accepted without `Secure`; cookie validator is a no-op (DEF-04)

- **Severity:** LOW
- **Area / cases:** `AUTH-11`, `DEP-11`
- **Description:** `Settings._validate_cookie_samesite` returns `value` unconditionally. With `COOKIE_SAMESITE=none` and `COOKIE_SECURE=false` (non-production), the app accepts the setting and emits `SameSite=None` cookies without `Secure`. Modern browsers reject such cookies, breaking login/CSRF; in production `cookie_secure_effective` forces `Secure=true`, so production is unaffected.
- **Evidence:** `docs/testing/evidence/defect_repros.json` (`DEF-04`: `accepted=true`, `samesite=none`, `secure_effective=false`). Source: `backend/app/core/config.py` lines ~92–96 and cookie setter in `backend/app/api/v1/endpoints/auth.py`.
- **Expected:** Startup/validation rejects `COOKIE_SAMESITE=none` unless effective `Secure` is true (or coerces `Secure`), with an actionable error.
- **Actual:** Configuration accepted; validator has no effect.
- **Impact:** Misconfiguration foot-gun (cross-site deployments on HTTP); local default is `strict`/`lax`, so tested flows are unaffected.
- **Root cause:** Incomplete validator with both branches returning `value`; no model-level combination check with `cookie_secure_effective`.
- **Remediation:** Replace field validator with a `model_validator(mode="after")` that raises when `cookie_samesite == "none"` and not `cookie_secure_effective`; add test cases for both production/non-production combinations.
- **Retest plan:** Settings unit tests assert rejection for `none+insecure+development` and acceptance for `none+production` (or explicit `COOKIE_SECURE=true`).
- **Status:** OPEN.

### BUG-05 — Runtime dependency `react-router-dom` 6.30.1 has high-severity advisories (sanitizer gap)

- **Severity:** HIGH (dependency severity; contextual exploitability MEDIUM)
- **Area / cases:** `SEC-05`, `DEP-07`, `UI-22`
- **Description:** `npm audit --omit=dev` reports 3 high-severity advisories through the direct runtime dependency `react-router-dom` 6.30.1 (`@remix-run/router`, `react-router`, `react-router-dom`): React Router XSS via open redirects (GHSA-2w69-qvjg-hvjx), open redirect via backslash in `<Link>`/`useNavigate` (GHSA-wrjc-x8rr-h8h6), external redirect via untrusted paths, protocol-relative `//` redirects, tab-character redirects, and a high-severity ReDoS in `matchPath`/`matchRoutes` (GHSA-x8j4-g9rr-8j87). Full audit also reports 22 advisories total (3 critical, 8 high, 9 moderate, 2 low), with the critical/high ones in dev/test tooling (`vitest`, `vite`, `tinypool`, `@playwright/test`, `jsdom`, `postcss`, `eslint`).
- **Evidence:** `docs/testing/evidence/npm_audit_details.txt`; `npm audit --omit=dev` summary reproduced in `TEST_EXECUTION_REPORT.md`. Fix available: `react-router-dom` 6.30.6 (semver-compatible, not applied during QA).
- **Application-level aggravating factor:** `frontend/src/pages/LoginPage.tsx::sanitizeRedirect` blocks non-`/`, `//`, `/login`, `/register`, but not backslash (`/\evil.example`) or control characters. `node -e "new URL('/\\\\evil.example/x','http://localhost:5173').href"` resolves to `http://evil.example/x`. The login redirect target (`state.from`) normally comes from in-app `<Navigate state={{from: location}}>`; no end-to-end external redirect was demonstrated in the live UI run, but the sanitizer is weaker than the threat model implies.
- **Expected:** Runtime dependency tree free of known high advisories; redirect targets strictly constrained to same-origin paths (reject `\`, encoded backslashes, control chars, protocol-relative forms).
- **Actual:** Vulnerable runtime packages shipped in production bundle; sanitizer accepts backslash-prefixed path.
- **Impact:** Crafted same-origin URLs combined with history state could redirect a freshly authenticated user off-site (phishing/XSS class); ReDoS requires attacker-controlled route matching load. Authenticated console routes are otherwise same-origin links; no live exploit found.
- **Root cause:** Unpatched `react-router-dom` range `6.30.1` in `frontend/package.json` / lockfile; hand-written `sanitizeRedirect` only checks prefixes.
- **Remediation:** Upgrade `react-router-dom` to `6.30.6` (or later patched 6.x/7.x after regression), run `npm audit` again; harden `sanitizeRedirect` to allow only absolute same-origin paths starting with a single `/`, disallow `\`, `%5c`, control/non-ASCII whitespace, and resolve via `new URL(candidate, window.location.origin)` equality check; add Vitest unit cases; upgrade dev tooling (`vitest` 2.1.9, `vite` 5.4.21, `@playwright/test`, `postcss`, `jsdom`, `eslint`) in a separate dependency-maintenance change.
- **Retest plan:** `npm audit --omit=dev` returns 0 high/critical (or documented exceptions); `npm run test`, `typecheck`, `build`, `test:e2e` remain green; unit tests for redirect sanitizer.
- **Status:** OPEN.

### BUG-06 — Request-body cap bypassed without `Content-Length` (chunked transfer encoding)

- **Severity:** LOW (denial-of-service hardening)
- **Area / cases:** `SEC-04`, `API-02`
- **Description:** `csrf_protection_middleware` enforces the 1 MB cap only when a `Content-Length` header is present. A request sent with `Transfer-Encoding: chunked` and no `Content-Length` bypasses the header check; the ASGI server/FastAPI reads and parses the body (observed response is a structured 422 rather than 413) once the full ~1.2 MB payload has been buffered.
- **Evidence:** `docs/testing/evidence/live_extra_qa.json` (`SEC-04`), source `backend/app/core/middleware.py` lines ~68–82.
- **Expected:** HTTP 413 `PAYLOAD_TOO_LARGE` before endpoint parsing for any body over 1 MB, regardless of framing.
- **Actual:** No 413; body processed by route validation (422 for oversized login payload) after full buffering.
- **Impact:** An unauthenticated client can force the backend to buffer bodies larger than the advertised limit (up to the server/uvicorn/proxy limits), weakening the anti-DoS cap. Default uvicorn has no built-in body limit; nginx (Compose) caps at 2 MB, so exposure is bounded to ~2 MB in the containerized deployment but unbounded when backend is exposed directly.
- **Root cause:** Header-only trust (`if content_length:`); no streaming wrapper counting received bytes.
- **Remediation:** Wrap `request.receive` in an ASGI middleware that counts bytes and aborts with 413 once >1 MB (or use a Starlette middleware reading `request.stream()` with a running total and returning 413); keep the fast header check; add test using chunked generator.
- **Retest plan:** Chunked >1 MB request returns 413; normal bodies unaffected; existing oversized `Content-Length` test (`test_oversized_body_returns_structured_413_with_security_headers`) still passes.
- **Status:** OPEN.

### BUG-07 — `.env.example` accepts an unchanged placeholder database password

- **Severity:** LOW
- **Area / cases:** `DEP-08`
- **Description:** `.env.example` sets `POSTGRES_PASSWORD=change-me-local-db-password` and `DATABASE_URL` with the same known value. `JWT_SECRET_KEY=change-me` is deliberately too short and rejected by Settings validation, but the DB password placeholder is non-empty and would be accepted verbatim by `docker compose up` (Compose only checks `${POSTGRES_PASSWORD:?Set ...}`).
- **Evidence:** `.env.example` lines 12–26; `docker-compose.yml` lines 18–20, 40. Static review only (Docker unavailable).
- **Expected:** Unchanged template credentials cannot start a running stack, or the quick-start fails with an explicit instruction.
- **Actual:** A user who runs `cp .env.example .env` without editing can boot Postgres and backend bound to `127.0.0.1` with a publicly known password.
- **Impact:** Low in default local deployment (ports bound to loopback); dangerous if someone changes the port bindings or exposes the stack without setting secrets. README/Compose comments do instruct editing values.
- **Root cause:** No validation rejecting the known placeholder in Compose/entrypoint.
- **Remediation:** Leave `POSTGRES_PASSWORD=` blank in `.env.example` (forcing Compose's `:?` error), or add a startup check rejecting the placeholder; keep comments instructing `openssl rand`/`secrets.token_urlsafe`. Document a rotation step.
- **Retest plan:** Static/template check plus Compose config validation (`docker compose config`) once Docker is available; unedited `.env` must fail fast.
- **Status:** OPEN.

### BUG-08 — nginx asset location drops server-level security headers

- **Severity:** INFORMATIONAL
- **Area / cases:** `DEP-10`
- **Description:** `frontend/nginx.conf` sets CSP, Referrer-Policy, Permissions-Policy and X-Frame-Options at `server` level, but the `location /assets/` block declares its own `add_header` directives. In nginx, `add_header` in a location suppresses inheritance of all server-level `add_header` directives, so hashed JS/CSS/font responses carry only `Cache-Control` and `X-Content-Type-Options` (no CSP/Referrer-Policy/Permissions-Policy/X-Frame-Options). `index.html` and `/` keep the full set.
- **Evidence:** `frontend/nginx.conf` lines 26–30, 55–60, 63–69; static config review (nginx not run locally; Docker unavailable).
- **Expected:** Security headers consistent on all responses.
- **Actual:** Reduced header set on `/assets/*`.
- **Impact:** Very low: assets are static immutable files with correct MIME type + `nosniff`; CSP on documents is what blocks script execution, and HTML responses retain the full CSP. Style/script/font response headers are defense-in-depth only.
- **Root cause:** nginx `add_header` inheritance rules.
- **Remediation:** Repeat the full header set in `/assets/` (or use an `include snippets/security-headers.conf` in every location, or nginx 1.29 `add_header_inherit merge` when available).
- **Retest plan:** `curl -I` an asset once the nginx container can be built/run; all headers present.
- **Status:** OPEN.

### BUG-09 — Repeated identical state-changing tool calls execute on every iteration (no execution-level dedupe)

- **Severity:** MEDIUM
- **Area / cases:** `LLM-05`, `AGENT-13`, `TOOL-08`
- **Description:** When the model returns the same tool call (identical tool name and arguments) on successive iterations of one agent execution, each iteration runs the tool again. The idempotency key is derived only from `(execution_id, iteration)` (`execution:{execution_id}:iteration:{iteration}`), so it prevents duplicate execution of the *same iteration step* (e.g., graph replay) but not repeated calls across iterations. The prompt includes an explicit stop rule ("Never repeat a tool call with the same arguments") after any successful tool result, yet small local models can ignore it.
- **Evidence:** `docs/testing/evidence/live_agent_qa.json` (`state.llm05_duplicate_evidence`): live `qwen3:4b` execution 5 ("Update record 1 with content Updated by Priya during live QA.") produced three `tool_executions` rows (ids 4, 5, 6), all `update_record` with identical arguments `{"record_id": 1, "title": null, "content": "Updated by Priya during live QA.", "category": null}`, all `EXECUTED` at 09:14:32, 09:16:29 and 09:18:22 UTC+5:30. Three `policy_decision` → `tool_invoked` → `tool_executed` audit triplets were recorded. Source: `backend/app/agents/graph.py` lines ~848–857 (`idempotency_key = f"execution:{execution_id}:iteration:{iteration}"`), `backend/app/agents/prompts.py` lines ~144–155 (stop-rule note), `AGENT_MAX_ITERATIONS=6`.
- **Expected:** A repeated identical write call within one execution should either be served from a per-execution dedupe cache without re-applying the side effect and told "already executed", or the graph should terminate/finalize after the first successful state-changing call. At most one side effect per distinct intended action per execution.
- **Actual:** Every repeated call is re-authorized, re-executed and re-audited. For idempotent `update_record` the end state was unchanged; for `create_record` the same loop would create duplicate records (and for `delete_record` the first call already pauses for approval, so it is protected by HITL). The repetition also extends latency and can exhaust the 6-iteration budget, ending in `ITERATION_LIMIT` instead of a final answer.
- **Impact:** Unintended duplicate records / mutations and wasted CPU inference on small local models; data-integrity and resource-exhaustion risk. Bounded by iteration cap (6) and by approval gate for deletes.
- **Root cause:** Idempotency scope is the iteration step, not the logical tool invocation; no check of prior `completed_steps` for identical `(tool_name, canonical_arguments)` in `agent_node` / tool-execution node; reliance on prompt instructions alone.
- **Remediation:** Before executing a side-effect tool, look up prior `tool_result` steps (or query `tool_executions` by execution + canonical `(tool_name, args_hash)`): if a prior identical call succeeded, return the cached result with a synthetic `ALREADY_EXECUTED` note and do not execute again; and/or after a successful state-changing tool call (`create_record`, `update_record`, `delete_record`), force the next node to finalize from that result instead of allowing another tool call. Add deterministic `FakeLLMProvider` tests that return the same `create_record`/`update_record` call for N iterations and assert a single row/side effect.
- **Retest plan:** New pytest integration test asserts one `records` row and one `tool_executions` row for a model looping on identical `create_record`; live Qwen prompt `Update record ...` should complete with one update or terminate cleanly without duplicate rows.
- **Status:** OPEN.

### BUG-10 — Interrupted executions remain `RUNNING` forever; no startup reconciliation

- **Severity:** LOW (reliability)
- **Area / cases:** `REL-05`, `LLM-05`
- **Description:** If the backend process dies or is restarted while an agent turn is in flight (including an external client disconnect), the `agent_executions` row stays `execution_status='RUNNING'` with `completed_at=NULL`; no error code, response, or audit event is recorded. On startup the app does not reconcile stale `RUNNING` executions or their in-progress `tool_executions` rows.
- **Evidence:** `docs/testing/evidence/live_agent_qa.json` (`state.stale_running_executions=[5]`; execution 5 still `RUNNING` after the QA backend process was terminated mid-turn and restarted); source grep for `ExecutionStatus.RUNNING` shows only creation (`agent_service.py:105`), guards in graph/executor, and the enum/model default — no startup sweep. Automated tests only cover pending *approvals* surviving restart (which passed), not mid-turn crashes.
- **Expected:** On startup (or via a sweep), executions older than a configurable threshold that are still `RUNNING` without a live worker are marked `FAILED` (`EXECUTION_INTERRUPTED`) with an audit event and the user can see the failure; pending approvals remain resumable.
- **Actual:** Stale `RUNNING` row persists indefinitely; execution history shows an in-progress request that will never complete.
- **Impact:** Operators/auditors see misleading "Running" executions and blocked-looking sessions; no data corruption (DB write tool transactions were committed per iteration; approval flows are stored separately). With CPU-only inference turns lasting several minutes, a deploy/restart mid-turn is realistic.
- **Root cause:** No lifecycle reconciliation at startup; synchronous request runs graph inline without lease/heartbeat.
- **Remediation:** At startup, mark `RUNNING` executions whose `started_at` precedes process boot (or threshold) as `FAILED`/`EXECUTION_INTERRUPTED`, mark `tool_executions` in `EXECUTING` state as `FAILED`, write audit events; alternatively move agent execution to a tracked background job with heartbeat and resume policy. Add test simulating a stale row before app startup.
- **Retest plan:** Insert a stale `RUNNING` execution and pending `tool_execution`, restart app/runtime fixture, assert execution becomes `FAILED` with audit event and API reflects it; normal pending approval still survives.
- **Status:** OPEN.

### BUG-11 — Rejected workflow emits duplicate `agent_execution_rejected` audit events

- **Severity:** LOW (audit quality)
- **Area / cases:** `HITL-10`, `AUDIT-06`
- **Description:** When a reviewer rejects a pending approval, the terminal `agent_execution_rejected` event is written twice for the same execution. `approval_service.reject_request` marks the execution `REJECTED` in the same transaction as the rejection and writes `agent_execution_rejected` (so the state is safe even if resumption is interrupted). It then resumes the graph; `finalize_result` maps `ExecutionStatus.REJECTED` through `_TERMINAL_AUDIT` and writes a second `agent_execution_rejected` event for the same terminal status.
- **Evidence:** `docs/testing/evidence/live_rejection_verify.json` (`HITL-10`: events `['agent_execution_started', 'policy_decision', 'approval_requested', 'approval_rejected', 'agent_execution_rejected', 'agent_execution_rejected']`). Source: `backend/app/services/approval_service.py` lines ~483–497 and `backend/app/services/agent_service.py` lines ~29–35, ~294–322.
- **Reproduction:** Reject any pending approval in the live QA stack and query `SELECT event_type FROM audit_logs WHERE execution_id = <id> ORDER BY id`; two consecutive `agent_execution_rejected` rows appear after `approval_rejected`. No second side effect occurs; approval rejection itself is correct (`HITL-08/09/11/12` pass).
- **Expected:** Exactly one terminal `agent_execution_rejected` audit event per rejected execution (the resume/finalize path detects the already-recorded terminal status and skips the duplicate).
- **Actual:** Two identical-outcome `agent_execution_rejected` events.
- **Impact:** Audit noise/duplicate counts for rejected workflows; traceability and SIEM aggregation may double-count rejections. No authorization or state-integrity impact.
- **Root cause:** Terminal status is audited both in the transactional approval decision and again unconditionally in `finalize_result`.
- **Remediation:** In `finalize_result`, skip writing the terminal event when the execution was already in a terminal state with the same status/error (or make `write_audit` idempotent for `(execution_id, event_type, terminal transition)`); keep the pre-resume terminal recording as the safety net. Add pytest assertion that rejection produces exactly one `agent_execution_rejected` event, including when resumption fails after the rejection commit.
- **Retest plan:** Existing rejection tests plus a new count assertion; live rejection `AUDIT` event list contains one `agent_execution_rejected`; `HITL-10` passes.
- **Status:** OPEN.

### BUG-12 — Dev/test toolchain carries critical/high npm advisories (non-runtime)

- **Severity:** MEDIUM (development supply chain; not shipped in the production bundle)
- **Area / cases:** `DEP-09`
- **Description:** `npm audit --json` reports 22 advisories total. Three are runtime `react-router-dom` advisories (tracked as BUG-05); the remaining 19 are in dev/test/build packages: 3 critical (`tinypool` prototype-pollution-to-RCE through `vitest`; `vite` chain), 5 high (`@playwright/test`/`playwright`, `jsdom`/`parse5`, `postcss`), 9 moderate (`@typescript-eslint/*`/`minimatch`, `vitest`, `vite`/`esbuild`), and 2 low (`eslint`/`@eslint/plugin-kit`). `npm audit --omit=dev` excludes all 19.
- **Evidence:** `docs/testing/evidence/npm_audit_details.txt` (full audit summary `{"critical":3,"high":8,"moderate":9,"low":2,"total":22}` minus runtime 3 high leaves these 19). Fixes suggested by npm are available within current major ranges for most packages (`vitest` 2.1.9, `vite` 5.4.21, `@playwright/test` 1.66.1, `postcss` 8.5.35, `eslint` 9.39.5, `typescript-eslint` 8.77.0); `jsdom` 29.1.1 is a semver-major upgrade.
- **Expected:** Dev/test toolchain free of critical/high advisories, or a documented risk acceptance since it is not deployed to production.
- **Actual:** Advisories present in the working tree and lockfile; not upgraded during QA to preserve baseline reproducibility.
- **Impact:** A developer running malicious repo content/tests or exposing the Vite dev server could be exposed to RCE/file-read classes; production static bundle is unaffected by these dev-only packages. `vite preview`/dev server on loopback reduces exposure.
- **Root cause:** Lockfile pins older versions from initial scaffold; Dependabot/audit maintenance has not been run.
- **Remediation:** Schedule a dependency-maintenance change: upgrade dev packages (vitest, vite, @playwright/test, postcss, typescript-eslint, eslint; evaluate jsdom major), run `npm audit`, and rerun Vitest/Playwright/build/typecheck/lint. Alternatively document formal risk acceptance for dev-only tooling.
- **Retest plan:** `npm audit --json` shows 0 critical/high (or only accepted/documented dev exceptions); all frontend quality gates and tests remain green.
- **Status:** OPEN.

## 3. Disposition

None of the open defects is a confirmed authorization bypass, approval-integrity failure, secret leak, or data-loss bug. BUG-05 (vulnerable runtime router + shallow redirect sanitizer) is the highest-priority remediation, followed by BUG-09 (duplicate side effects from repeated model tool calls), BUG-12 (dev/test toolchain advisories), BUG-01 (misleading, unenforced timeout), BUG-06 (body cap bypass), and configuration/reliability/audit-quality hardening (BUG-04, BUG-07, BUG-10, BUG-11). Approvals, RBAC, ownership, prompt-injection blocking, audit append-only and the live UI flow were verified on the baseline; remediation changes should be made in a separate change set with the retests listed above and a full regression run (see `REGRESSION_REPORT.md`).
