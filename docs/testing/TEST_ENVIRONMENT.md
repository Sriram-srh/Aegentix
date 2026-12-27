# AEGENTIX Test Environment

**Report date:** 2026-12-27 (UTC)
**Repository:** `C:\Users\HP\OneDrive\Documents\Aegentix`
**Baseline:** branch `main`, commit `c263d9a`; QA artifacts are uncommitted under `docs/testing/` (raw harnesses/logs are gitignored under `.local/qa/`).
**Working tree at start:** clean except untracked `docs/testing/`.
**Code/dependency changes during QA:** none (no source edits, no dependency upgrades, no `.env` creation, no dev database mutation).

## 1. Hardware and operating system

| Item | Value |
|---|---|
| Host | Windows, 12th Gen Intel Core i3-1215U (CPU-only, no GPU inference) |
| Physical memory | 7,863 MB (8 GB) total; ~7.4-7.6 GB in use during live Qwen inference |
| CPU utilization during live agent turns | ~88-98% sampled (see `docs/testing/evidence/performance_qa.json`) |
| Local inference | Ollama 0.40.19, model `qwen3:4b` (2.5 GB), `LLM_REASONING=false`, `LLM_MAX_TOKENS=4096` |

## 2. Software stack

| Component | Version / path | Notes |
|---|---|---|
| Python | 3.14.2 (`backend/.venv`) | AGENTS minimum is 3.11+ |
| Backend | FastAPI app factory `app.main:create_app` via uvicorn on `127.0.0.1:8000` | QA backend points to isolated `aegentix_qa` |
| Database | PostgreSQL 17.6 at `127.0.0.1:55432` | Local PostgreSQL binaries under `.local/postgres` |
| Node / npm | Node v24.12.0, npm 11.6.2 | |
| Frontend | Vite dev server `http://localhost:5173` proxying `/api` to `http://127.0.0.1:8000` | Reused native dev server |
| ORM/migrations | SQLAlchemy + Alembic; head `0002_audit_append_only` | QA DB migrated with `alembic upgrade head` |
| Test runner backend | pytest + HTTPX TestClient + `FakeLLMProvider` | 204 tests |
| Test runner frontend | Vitest 2.1.8 + React Testing Library (79 tests), Playwright 1.49.1 Chromium (28 mocked tests) | Existing e2e suite uses mocked backend |
| Live QA browser automation | Playwright Chromium via `frontend/node_modules/@playwright/test`, custom harness under `.local/qa/` | Desktop 1440x1000 and mobile 390x844 (touch, DPR 2) |
| Python security audit | OSV.dev batch API query for 76 installed distributions (substitute for unavailable `pip-audit`) | `python_osv_audit.json` |
| npm audit | `npm audit --json` (all) and `npm audit --omit=dev` (runtime) | 22 advisories total; 3 high runtime |

## 3. Environments and databases

| Environment | Database | Used for | Mutability |
|---|---|---|---|
| Backend automated tests | `aegentix_test` (PostgreSQL, session/migrations fixtures) | 204 pytest tests | Disposable test DB |
| Isolated live QA | `aegentix_qa` (PostgreSQL 17.6) | Live API, agent, UI, approval, performance checks | Dropped/recreated by QA harness `.local/qa/setup_qa_db.py` |
| Development data | `aegentix` (PostgreSQL) | Read-only snapshot only | **Untouched** (users=5, records=12, knowledge=11, tools=6, executions=22, audit_logs=148, approvals=1) |
| Satisfaction/frontend mocked e2e | In-memory `frontend/e2e/mock-backend.ts` | Existing 28 Playwright tests | No backend/DB/Ollama needed |

### Isolated QA accounts (synthetic, requested mapping)

| Display name | Username | Role | Purpose |
|---|---|---|---|
| Arjun | `arjun` | ADMIN | Admin console, approvals reviewer, tool toggles, users/audit |
| Priya | `priya` | OPERATOR | Record create/update/delete request, approvals reviewer |
| Karthik | `karthik` | VIEWER | Read-only chat, permission denial, UI/viewer restrictions |

- Credentials were generated for QA and stored only in gitignored `.local/qa/qa_accounts.json`; they are never printed, logged, or committed.
- `live_api_qa.py` also created a temporary viewer `qa_temp_viewer` in the isolated QA DB as part of registration testing; this never touched the dev database.
- Seeded data in `aegentix_qa`: 6 tools (`delete_record` initially disabled, later enabled via admin API in RBAC-07), 6 knowledge articles, 0 records before agent tests. The real dev DB accounts (`admin`, `live.operator`, `demo_admin`, `demo_operator`, `demo_viewer`) were not modified.

### QA backend configuration (secrets redacted)

- `DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_qa`
- `ENVIRONMENT=development`, `SEED_ON_STARTUP=true`, `AUTO_SETUP_CHECKPOINTER=true`
- `COOKIE_SAMESITE=lax`, `COOKIE_SECURE=false` (HTTP localhost; production defaults force secure cookies)
- `JWT_SECRET_KEY`: fresh random 48-byte value generated in process for each QA backend restart; never written to reports/logs
- `OLLAMA_BASE_URL=http://127.0.0.1:11434`, `OLLAMA_MODEL=qwen3:4b`, `LLM_REASONING=false`, `LLM_TIMEOUT_SECONDS=300`
- `RATE_LIMIT_ENABLED=true`, window 60 s, auth 20/min, agent 30/min, approvals 30/min, default 120/min
- `CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`
- No `.env` file exists in the repository; QA environment variables were supplied to the process only.

## 4. External dependencies and limitations

| Dependency | Availability | Impact on testing |
|---|---|---|
| Local Ollama | Available (`127.0.0.1:11434`), CPU-only | Real model turns take 97.9-393.8 s (8 recorded turns); all live prompts run sequentially |
| Docker / Docker Compose | **Not available** | Dockerfiles, Compose file and nginx config statically reviewed; build/run tests marked `BLOCKED` (`DEP-*`) |
| `pip-audit` | Not installed in venv | OSV.dev batch API used for Python package audit (76 packages, 0 matches) |
| Remote package/model downloads | Not performed | No model pulls, no dependency installs/upgrades |
| Paid APIs | Not used | Only local Ollama and mocked/deterministic `FakeLLMProvider` |
| `psutil` | Not installed | System CPU/RAM sampled via Windows API/powershell helper (`.local/qa/sample_system.py`) |

## 5. Evidence and artifact locations

- Curated evidence (committed with reports): `docs/testing/evidence/`
  - `backend_collected_tests.txt` — 204 collected pytest node IDs
  - `live_api_qa.json` — 33 live API/RBAC/auth/DB/audit checks (32 PASS, 1 NOT IMPLEMENTED)
  - `db_audit_checks.json` — 8 DB integrity/security checks (all PASS)
  - `defect_repros.json` — runtime reproductions of code-review defect candidates
  - `live_agent_qa.json` — 8 live Qwen agent checks + timings
  - `live_approval_verify.json` — post-UI approval verification + IDOR checks
  - `live_rejection_verify.json` — post-UI rejection verification + IDOR checks (duplicate rejection audit event found on review → BUG-11)
  - `live_restart_verify.json` — pending approval persistence across backend restart
  - `live_extra_qa.json` — live prompt-injection, oversized chat and chunked-body probes
  - `live_ui_qa.json`, `ui_followup.json`, `redirect_probe.json` and `ui_*.png` — live desktop/mobile browser checks, follow-up checks, redirect sanitizer probe and screenshots
  - `performance_qa.json` — API concurrency, real LLM turn latency, approval lifecycle and system resource measurements
  - `python_osv_audit.json`, `npm_audit_details.txt` — dependency audit evidence
  - `secret_scan.json` — repository and QA log credential scan
- Raw harnesses, process logs, PID files and QA credentials: `.local/qa/` (gitignored; credentials never included in reports).
- Backend suite logs: `.local/qa/backend_pytest.log`, `.local/qa/backend_ruff.log`.
- Frontend suite logs: `.local/qa/frontend_format_check.log`, `frontend_typecheck.log`, `frontend_lint.log`, `frontend_test.log`, `frontend_build.log`, `frontend_e2e.log`.
- QA backend process at end of session: `127.0.0.1:8000` running against `aegentix_qa` (log `.local/qa/live-backend.out.log` / `.err.log`, PID file `.local/qa/live-backend.pid`). Vite remains on `http://localhost:5173`.

## 6. Test execution commands (reference)

```powershell
# Backend lint + full test suite (PostgreSQL test DB, FakeLLMProvider)
backend\.venv\Scripts\python.exe -m ruff check app tests
backend\.venv\Scripts\python.exe -m pytest
# Frontend quality gates and tests
cd frontend
npm run format:check
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e
```

All commands above exited 0; detailed results are in `TEST_EXECUTION_REPORT.md`.
