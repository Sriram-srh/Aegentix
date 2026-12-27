# AEGENTIX — Final Pre-Deployment Safety Checklist

> **Review Date:** 2026-12-27
> **Target Stack:** Vercel Hobby (Frontend) + Render Free (Backend) + Neon PostgreSQL Free (Database) + Google Gemini API
> **Review Scope:** Direct code, configuration, git, build, and test inspection.

---

## 1. Cross-Origin Authentication (Vercel <-> Render)

| Check | Status | Evidence |
|---|---|---|
| `SameSite=None` and `Secure` cookies configured for Render | **PASS** | `render.yaml` sets `COOKIE_SECURE: "true"` and `COOKIE_SAMESITE: none`; `backend/app/core/security.py` (`set_auth_cookies` / `clear_auth_cookies`) applies `httponly=True`, `secure=settings.cookie_secure_effective`, `samesite=settings.cookie_samesite`. |
| CORS configured with `allow_credentials=True` and exact origin | **PASS** | `backend/app/main.py` configures `CORSMiddleware(allow_origins=effective_settings.cors_origins_list, allow_credentials=True, allow_headers=["Authorization", "Content-Type", effective_settings.csrf_header_name])`. `backend/app/core/config.py` rejects `*` wildcards. |
| CSRF token lifecycle across cross-origin SPA | **PASS** | `frontend/src/context/AuthContext.tsx` stores `csrf_token` in memory from `/auth/login` and `/auth/me` (`setCsrfToken`). `frontend/src/api/client.ts` attaches `X-CSRF-Token` on `POST`/`PATCH`/`PUT`/`DELETE` with `credentials: 'include'`. `backend/app/core/middleware.py` validates `Origin in cors_origins_list` and `constant_time_equals(cookie_token, header_token)`. |
| Login, session restoration (`/auth/me`), logout & protected requests | **PASS** | Verified in `backend/tests/integration/test_auth.py`, `test_password_management.py`, and `frontend/e2e/auth.spec.ts`. |
| Browser third-party cookie restrictions | **NEEDS MANUAL VERIFICATION** | `*.vercel.app` and `*.onrender.com` are different eTLD+1 sites. Strict browser privacy modes (Safari ITP, Chrome Incognito blocking third-party cookies) may block `SameSite=None` cookies. Verify in target browsers after deploy; if blocked, map both under one apex domain (`app.domain.com` & `api.domain.com`). |

---

## 2. Production Database Initialization

| Check | Status | Evidence |
|---|---|---|
| `python -m app.cli seed` scope | **PASS** | `backend/app/db/seed.py` (`seed_all`) only upserts the 6 code-defined `ToolRegistry` entries (`delete_record` disabled by default) and 6 `KnowledgeArticle` rows. Zero users or passwords are created. |
| No default passwords or demo users in production | **PASS** | `backend/app/cli.py` (`_seed_demo`) explicitly refuses to run when `ENVIRONMENT=production`; `render.yaml` and `.env.production.example` set `SEED_ON_STARTUP=false`. |
| `python -m app.cli create-admin` security | **PASS** | `backend/app/cli.py` (`_create_admin`) validates via `RegisterRequest` (12–128 chars), hashes with Argon2id (`hash_password`), creates `Role.ADMIN`, and audits `USER_REGISTERED`. |
| Alembic migrations safe and repeatable | **PASS** | `0001_initial` -> `0002_audit_append_only` -> `0003_password_management` ran cleanly against PostgreSQL 17 in `test-backend.ps1` (239 tests passed). |

---

## 3. Render Deployment

| Check | Status | Evidence |
|---|---|---|
| Dockerfile location & build context | **PASS** | `render.yaml` sets `dockerfilePath: ./backend/Dockerfile` and `dockerContext: ./backend`, matching `backend/Dockerfile` (`COPY requirements.txt`, `migrations`, `app`). |
| Start command & `$PORT` handling | **PASS** | `backend/Dockerfile` `CMD` runs `alembic upgrade head && exec uvicorn app.asgi:app --host 0.0.0.0 --port ${PORT:-8000}`. |
| Health-check behavior | **PASS** | `render.yaml` sets `healthCheckPath: /api/v1/health`; `backend/app/api/v1/endpoints/health.py` runs `SELECT 1` and returns `200` (`ok`) or `503` (`degraded`). |
| Single worker for in-memory rate limiting | **PASS** | `uvicorn` runs with 1 worker (no `--workers` flag), matching `InMemoryRateLimiter` in `backend/app/core/rate_limit.py`. |
| DB connections & LangGraph checkpoint persistence | **PASS** | `backend/app/agents/checkpointer.py` uses `PostgresSaver` against PostgreSQL (`CHECKPOINT_BACKEND=postgres` in `render.yaml`), surviving Render restarts. |

---

## 4. Neon PostgreSQL

| Check | Status | Evidence |
|---|---|---|
| SSL support | **PASS** | `postgresql://...?sslmode=require` is preserved by `make_url` in `checkpointer.py` and SQLAlchemy `create_db_engine`. |
| Connection pooling & URL normalization | **PASS** | `backend/app/core/config.py` normalizes `postgres://` and `postgresql://` to `postgresql+psycopg://` (verified by `test_neon_postgres_url_is_normalized_to_psycopg`). `backend/app/core/database.py` sets `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, `max_overflow=5`. |
| Live Neon connectivity & cold-start latency | **NEEDS MANUAL VERIFICATION** | Requires live Neon `DATABASE_URL` configured on Render. |

---

## 5. Google Gemini Integration

| Check | Status | Evidence |
|---|---|---|
| API key backend-only | **PASS** | `GEMINI_API_KEY` is `SecretStr` in `backend/app/core/config.py`, read only in `GeminiLLMProvider` (`backend/app/agents/provider.py`), and never returned by `/api/v1/settings` or bundled into `frontend/dist/`. |
| Quota, timeout & invalid output handling | **PASS** | `GeminiLLMProvider` uses `request_timeout=settings.llm_timeout_seconds`, `max_retries=2`, and catches `OutputParserException`, `ValidationError`, and transport/quota errors as `LLMProviderError` without leaking provider secrets or crashing the server. |
| Live Gemini API turn | **NEEDS MANUAL VERIFICATION** | Requires live `GEMINI_API_KEY` on Render. |

---

## 6. Security

| Check | Status | Evidence |
|---|---|---|
| `.env` and secrets excluded from Git | **PASS** | `.gitignore` ignores `.env`, `.env.*` (except `.env.example`), `.local/`, `*.db`, `*.sqlite*`, `*.log`. |
| No demo credentials in production assets | **PASS** | `frontend/src/pages/LoginPage.tsx` gates Demo roles behind `import.meta.env.DEV`; `Select-String` on `frontend/dist/assets/*.js` found zero matches for `Testing@1122` or `demo_admin`. |
| Production CORS has no wildcard | **PASS** | `backend/app/core/config.py` raises `ValueError` if `*` is in `CORS_ORIGINS`. |
| RBAC (`ADMIN`, `OPERATOR`, `VIEWER`), approvals & audit | **PASS** | Verified by 239 passing pytest tests (unit, security, integration) and 80 passing Vitest tests. |

---

## 7. GitHub Readiness

| Check | Status | Evidence |
|---|---|---|
| `.gitignore` & tracked files hygiene | **PASS** | `git ls-files` confirmed zero `.env`, database dumps, `.log` files, or `.local/` artifacts are tracked. |
| Working tree review before push | **PASS** | `git status --short` shows only intended application, test, Docker/Render/Vercel config, and documentation files. |

---

## Remaining Blockers (External Manual Setup Only)
1. Provision Neon PostgreSQL project and obtain `DATABASE_URL`.
2. Deploy Render Free Web Service with `DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY`, and `CORS_ORIGINS`.
3. Deploy Vercel Hobby (`Root Directory: frontend`) with `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`.
4. Verify cross-origin login cookies in Chrome/Safari/Firefox once both URLs are live.

## Exact Manual Deployment Steps
1. Commit and push your changes to GitHub.
2. Create a Neon database -> copy `DATABASE_URL` (`postgresql://...?sslmode=require`).
3. Create a Render Web Service from `render.yaml` -> set `DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY`, and temporary `CORS_ORIGINS`.
4. Create a Vercel project (`Root Directory: frontend`) -> set `VITE_API_BASE_URL=https://<render-app>.onrender.com/api/v1` and deploy.
5. Update `CORS_ORIGINS` on Render to `https://<vercel-app>.vercel.app` and redeploy Render.
6. Run `python -m app.cli seed` and `python -m app.cli create-admin --username admin --email <your-email>` against your Neon `DATABASE_URL`.
7. Verify `https://<render-app>.onrender.com/api/v1/health` returns `200`, then sign in at `https://<vercel-app>.vercel.app/login`.
