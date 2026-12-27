# AEGENTIX — Free-Tier Deployment Readiness Report

> **Target Stack:** Vercel Hobby (Frontend) + Render Free (Backend) + Neon PostgreSQL Free (Database) + Google Gemini API
> **Date:** 2026-12-27
> **Final Status:** **READY WITH MANUAL CONFIGURATION**

---

## 1. Project Architecture Discovered

- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS (`frontend/`), using cookie-based auth (`credentials: 'include'`) and in-memory + cookie double-submit CSRF (`X-CSRF-Token`).
- **Backend:** Python 3.14 / FastAPI + SQLAlchemy 2 + Alembic + LangGraph (`backend/`), supporting Argon2id password hashing, JWT `token_version` invalidation, deterministic RBAC (`ADMIN`, `OPERATOR`, `VIEWER`), record ownership isolation, human-in-the-loop approvals, and append-only PostgreSQL audit logs.
- **AI Provider:** `GeminiLLMProvider` (`backend/app/agents/provider.py`) using `langchain-google-genai` (`ChatGoogleGenerativeAI`) with structured `AgentDecision` output and safe error mapping (`LLMProviderError`).

---

## 2. Files Inspected, Created, and Modified

### Files Inspected
- `AGENTS.md`, `.opencode/skills/aegentix-security-rules/SKILL.md`
- `frontend/src/api/client.ts`, `frontend/src/api/client.test.ts`, `frontend/src/context/AuthContext.tsx`, `frontend/src/pages/LoginPage.tsx`, `frontend/vite.config.ts`
- `backend/app/core/config.py`, `backend/app/core/database.py`, `backend/app/core/runtime.py`, `backend/app/core/middleware.py`, `backend/app/core/security.py`, `backend/app/agents/provider.py`, `backend/app/agents/checkpointer.py`, `backend/app/api/v1/endpoints/health.py`, `backend/Dockerfile`

### Files Created
- `frontend/vercel.json` — Vercel SPA history rewrites and security headers.
- `frontend/.env.example` — Documents `VITE_API_BASE_URL` for local dev vs Render production.
- `render.yaml` — Render Free Docker Web Service blueprint with health check and production env vars.
- `docs/FREE_DEPLOYMENT_GUIDE.md` — Complete 16-section deployment, verification, and rollback guide.
- `docs/FREE_DEPLOYMENT_READINESS_REPORT.md` — This readiness report.

### Files Modified
- `backend/Dockerfile` — Updated `CMD` to run `alembic upgrade head` and bind `uvicorn` to `${PORT:-8000}` for Render compatibility while preserving local port `8000`.
- `backend/app/core/config.py` — Added `postgres://` / `postgresql://` -> `postgresql+psycopg://` normalization for Neon URLs.
- `backend/app/core/database.py` — Added `pool_recycle=300`, `pool_size=5`, and `max_overflow=5` alongside `pool_pre_ping=True` for Neon free-tier connection lifecycle.
- `backend/tests/unit/test_production_config.py` — Added Neon URL normalization test.

---

## 3. Platform Compatibility

- **Vercel Compatibility:** **READY.** `VITE_API_BASE_URL` is configurable, `frontend/vercel.json` handles SPA nested routes, `sourcemap: false` is set, and production bundle contains zero secrets or demo credentials.
- **Render Compatibility:** **READY.** `backend/Dockerfile` binds `0.0.0.0:${PORT:-8000}`, runs `alembic upgrade head`, exposes `/api/v1/health`, disables `/docs` & `/openapi.json` in production, and uses 1 worker for in-memory rate limiting.
- **Neon Compatibility:** **READY.** Neon `postgresql://...?sslmode=require` URLs are auto-normalized to `postgresql+psycopg://`, `pool_pre_ping=True` and `pool_recycle=300` handle idle compute suspension, and LangGraph `PostgresSaver` persists approvals across Render restarts.
- **Gemini Compatibility:** **READY.** `GeminiLLMProvider` reads `GEMINI_API_KEY` from backend env only, maps quota/timeout/parser failures to `LLMProviderError`, and never bypasses RBAC or approval gates.

---

## 4. Security Review Results

- **Authentication & Cross-Origin Cookies:** Verified `HttpOnly`, `Secure` (`ENVIRONMENT=production`), `SameSite=none` (for Vercel -> Render cross-origin requests), and `X-CSRF-Token` double-submit + `Origin` allowlist validation.
- **Authorization & Agent Security:** Verified backend-enforced RBAC, record ownership isolation, deterministic risk levels, SHA-256 payload-bound approvals, self-approval prevention, and prompt-injection guardrails.
- **Bundle & Log Hygiene:** Verified production JS bundle contains no `Testing@1122`, `demo_admin`, `GEMINI_API_KEY`, `JWT_SECRET_KEY`, or DB credentials.

---

## 5. Known Limitations & Potential Costs

- **Free-Tier Cold Starts:** Render Free sleeps after 15 min idle; Neon Free suspends compute after ~5 min idle.
- **Single-Worker Rate Limiting:** In-memory rate limiter requires 1 Render worker.
- **Costs:** \$0/month on Vercel Hobby, Render Free, Neon Free, and Gemini API Free Tier (subject to provider quotas/non-commercial terms).

---

## 6. Remaining Manual Steps

1. Push code to GitHub (when ready).
2. Create Neon PostgreSQL database and copy `DATABASE_URL`.
3. Create Render Free Web Service from `render.yaml` / `backend/Dockerfile` and set secrets (`DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY`, `CORS_ORIGINS`).
4. Deploy `frontend/` on Vercel Hobby with `VITE_API_BASE_URL=https://<render-app>.onrender.com/api/v1`.
5. Run `python -m app.cli seed` and `python -m app.cli create-admin` against Neon.
