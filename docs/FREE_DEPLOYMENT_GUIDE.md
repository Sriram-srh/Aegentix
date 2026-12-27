# AEGENTIX — Free-Tier Production Deployment Guide

> **Stack:** Vercel Hobby (Frontend) + Render Free (Backend) + Neon PostgreSQL Free (Database) + Google Gemini API (LLM)

---

## 1. Prerequisites

- GitHub account with a private or public repository containing AEGENTIX.
- Free-tier accounts on:
  - **Neon** (https://neon.tech) — PostgreSQL database
  - **Render** (https://render.com) — FastAPI Docker Web Service
  - **Vercel** (https://vercel.com) — React/Vite SPA hosting
  - **Google AI Studio** (https://aistudio.google.com/apikey) — Gemini API key

---

## 2. GitHub Repository Preparation

Ensure `.env`, `.local/`, `node_modules/`, and `.venv/` are ignored by `.gitignore` (already configured). Never commit `.env` or real credentials.

---

## 3. Neon Database Setup

1. Create a new Neon project (free tier, choose a region close to your Render region, e.g., US East).
2. Copy the **Pooled** or **Direct** PostgreSQL connection string (`postgresql://user:password@ep-xxxx.aws.neon.tech/neondb?sslmode=require`).
3. Keep `sslmode=require` in the URL. AEGENTIX automatically normalizes `postgresql://` / `postgres://` to `postgresql+psycopg://` at startup and enables `pool_pre_ping=True` and `pool_recycle=300` to recover from Neon's 5-minute idle compute suspension.

---

## 4. Gemini API Configuration

1. Generate an API key in Google AI Studio.
2. Store it **only** in Render's `GEMINI_API_KEY` environment variable (never in Vercel or any `VITE_*` variable).
3. Configure `LLM_PROVIDER=gemini` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

---

## 5. Render Account & Backend Setup

1. In Render Dashboard, click **New + -> Web Service** (or **Blueprint** using `render.yaml` at the repo root).
2. Connect your GitHub repository:
   - **Runtime:** Docker
   - **Dockerfile Path:** `./backend/Dockerfile`
   - **Docker Context:** `./backend`
   - **Plan:** Free
   - **Health Check Path:** `/api/v1/health`
3. Render automatically injects `$PORT`; `backend/Dockerfile` runs `alembic upgrade head` and starts `uvicorn app.asgi:app --host 0.0.0.0 --port ${PORT:-8000}` with **1 worker**.

---

## 6. Environment Variable Configuration (Render)

Set these environment variables on the Render Web Service:

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `LOG_LEVEL` | `INFO` |
| `SEED_ON_STARTUP` | `false` |
| `AUTO_SETUP_CHECKPOINTER` | `true` |
| `CHECKPOINT_BACKEND` | `postgres` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `none` |
| `DATABASE_URL` | `<your Neon postgresql://...?sslmode=require URL>` |
| `JWT_SECRET_KEY` | `<random 48-byte URL-safe secret>` |
| `CORS_ORIGINS` | `https://<your-vercel-app>.vercel.app` |
| `LLM_PROVIDER` | `gemini` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_API_KEY` | `<your Gemini API key>` |
| `RATE_LIMIT_ENABLED` | `true` |

Generate `JWT_SECRET_KEY` locally:
```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

---

## 7. Vercel Account & Project Setup

1. In Vercel Dashboard, click **Add New -> Project** and import your GitHub repository.
2. Configure Build & Output Settings:
   - **Framework Preset:** Vite
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. `frontend/vercel.json` provides SPA history-mode rewrites (`/(.*) -> /index.html`) and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`).

---

## 8. Frontend & Backend URL Configuration

In Vercel **Project Settings -> Environment Variables**, add:

| Variable | Value |
|---|---|
| `VITE_API_BASE_URL` | `https://<your-render-service>.onrender.com/api/v1` |

*(No trailing slash. Never add backend secrets to Vercel.)*

---

## 9. CORS, HTTPS & Cookie Configuration

Because Vercel (`https://<app>.vercel.app`) and Render (`https://<api>.onrender.com`) are different origins:
- `CORS_ORIGINS` on Render **must** match the exact Vercel HTTPS origin (`https://<app>.vercel.app`, no trailing slash, no `*`).
- `COOKIE_SECURE=true` and `COOKIE_SAMESITE=none` allow the browser to send `HttpOnly` session cookies cross-site over HTTPS.
- `frontend/src/api/client.ts` retains `csrf_token` in memory from `/auth/login` and `/auth/me` responses and attaches `X-CSRF-Token` on all unsafe requests.

---

## 10. Database Migration Commands & First Admin

`backend/Dockerfile` runs `alembic upgrade head` automatically on every Render boot. To run manually or seed tools/knowledge and create your first admin:

```bash
# Run migrations manually against Neon
DATABASE_URL="postgresql+psycopg://..." alembic upgrade head

# Seed registered tools & 6 platform knowledge articles (no demo users)
DATABASE_URL="postgresql+psycopg://..." python -m app.cli seed

# Create initial ADMIN user
DATABASE_URL="postgresql+psycopg://..." python -m app.cli create-admin \
  --username admin \
  --email admin@example.com
```

---

## 11. First Deployment Procedure

1. Create Neon database and copy `DATABASE_URL`.
2. Deploy Render Web Service (`render.yaml` or manual Docker setup) and set all Render env vars (temporarily leave `CORS_ORIGINS` blank or set after Vercel URL is known).
3. Deploy Vercel project (`Root Directory: frontend`) with `VITE_API_BASE_URL` pointing to your Render URL.
4. Update Render's `CORS_ORIGINS` to your exact Vercel URL and trigger a Render redeploy.
5. Run `python -m app.cli seed` and `python -m app.cli create-admin` against your Neon URL.

---

## 12. Deployment Verification

1. Check Render health endpoint:
   ```bash
   curl -fsS https://<your-render-service>.onrender.com/api/v1/health
   ```
   Expect: `{"status":"ok","app":"AEGENTIX","version":"0.1.0","database":"ok"}`.
2. Open `https://<your-vercel-app>.vercel.app/login` (verify no Demo roles widget appears).
3. Sign in with your `ADMIN` account, verify Dashboard loads, refresh on `/tools` and `/executions` (verify SPA routing works), and test an Agent Chat turn with Gemini.

---

## 13. Troubleshooting

- **First request takes 30–60 seconds:** Render Free spins down after 15 minutes of inactivity; Neon Free suspends compute after ~5 minutes of inactivity. Subsequent requests are fast.
- **`403 CSRF_VALIDATION_FAILED` or login doesn't persist:** Verify `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and `CORS_ORIGINS` exactly matches `https://<your-vercel-app>.vercel.app`.
- **`503` or `LLM_UNAVAILABLE` in Agent Chat:** Verify `GEMINI_API_KEY` is valid and free-tier Gemini RPM/RPD quota has not been exceeded.

---

## 14. Free-Tier Limitations

- **Render Free:** 750 instance hours/month, spins down after 15 min idle (cold starts), 512 MB RAM, ephemeral local filesystem, single worker only (in-memory rate limiter).
- **Neon Free:** 0.5 GB storage, auto-suspends compute after ~5 min idle, limited point-in-time history. Take periodic `pg_dump` backups locally (`pg_dump "$DATABASE_URL" --format=custom > backup.dump`).
- **Vercel Hobby:** Non-commercial/personal use, 100 GB bandwidth/month.
- **Gemini Free Tier:** Subject to Google AI Studio RPM/TPM/RPD rate limits.

---

## 15. Rollback Instructions

- **Frontend:** In Vercel -> Deployments, click **Promote to Production** on the previous deployment.
- **Backend:** In Render -> Events/Deploys, redeploy the previous commit.
- **Database:** Restore from your `pg_dump` backup using `pg_restore` if a schema change needs reversal.

---

## 16. Security Checklist

- [ ] `ENVIRONMENT=production` set on Render (`/docs` and `/openapi.json` disabled)
- [ ] `SEED_ON_STARTUP=false` set on Render
- [ ] Strong random `JWT_SECRET_KEY` (>= 32 chars)
- [ ] `COOKIE_SECURE=true` and `COOKIE_SAMESITE=none`
- [ ] `CORS_ORIGINS` restricted to exact Vercel HTTPS URL
- [ ] `GEMINI_API_KEY` and `DATABASE_URL` stored only in Render (never in Vercel/git)
- [ ] Initial `ADMIN` created via CLI (no `seed-demo` in production)
