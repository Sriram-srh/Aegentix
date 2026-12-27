# AEGENTIX Production Deployment Guide

> **Product:** AEGENTIX – Intelligent Agents. Secured Actions.

---

## 1. Infrastructure Requirements

- **Compute:** Linux x86_64/arm64 VM or container host (minimum 2 vCPU, 4 GB RAM; 8+ GB RAM if co-locating local Ollama inference).
- **Storage:** Minimum 20 GB SSD for OS, Docker images, and persistent PostgreSQL volume (`aegentix_postgres_data`).
- **Runtime:** Docker Engine 24+ and Docker Compose v2+.
- **Network:** Inbound `443/tcp` (HTTPS) and `80/tcp` (HTTP-to-HTTPS redirect) only. Ports `5432` (PostgreSQL) and `8000` (FastAPI) must remain bound to `127.0.0.1` or internal Docker networks.

---

## 2. Hosting Prerequisites

- Registered domain name (e.g., `aegentix.example.com`) with DNS `A`/`AAAA` record pointing to the host.
- TLS-terminating reverse proxy in front of the `frontend` container (e.g., **Caddy**, **Traefik**, or **Nginx + Certbot**).
- Reachable LLM provider:
  - **Option A:** Private/remote Ollama instance reachable from the `backend` container (a cloud backend **cannot** reach a developer laptop's `localhost`).
  - **Option B:** Google Gemini API key (`LLM_PROVIDER=gemini`).

---

## 3. Environment Variable Configuration

Copy `.env.production.example` to `.env` on the server and replace all placeholders:

```bash
cp .env.production.example .env
chmod 600 .env
```

Key production values:
- `ENVIRONMENT=production` (automatically disables `/docs` and `/openapi.json`, enforces `Secure` cookies, and rejects SQLite or placeholder secrets at startup).
- `SEED_ON_STARTUP=false` (prevents automatic seeding in production; run `python -m app.cli seed` once if initial tool registry/knowledge rows are needed).
- `COOKIE_SECURE=true` and `COOKIE_SAMESITE=strict`.
- `CORS_ORIGINS=https://aegentix.example.com` (exact origin, never `*`).

---

## 4. Secret Generation Instructions

Generate cryptographically strong secrets on the host:

```bash
# JWT_SECRET_KEY (>= 32 chars)
python3 -c "import secrets; print(secrets.token_urlsafe(48))"

# POSTGRES_PASSWORD (URL-safe)
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Never commit `.env` or paste secrets into frontend `VITE_*` variables or source files.

---

## 5. PostgreSQL Setup

`docker-compose.yml` provisions `postgres:17-alpine` with:
- Persistent named volume: `aegentix_postgres_data` (`/var/lib/postgresql/data`).
- Loopback-only host binding (`127.0.0.1:5432:5432`).
- Built-in `pg_isready` health check.

Note: `audit_logs` has PostgreSQL append-only triggers (`0002_audit_append_only`) preventing `UPDATE`, `DELETE`, and `TRUNCATE` by application roles.

---

## 6. Database Migration Commands

`docker-compose.yml` runs `alembic upgrade head` automatically before starting `uvicorn`. To run or verify migrations manually:

```bash
docker compose run --rm backend alembic upgrade head
docker compose run --rm backend alembic current
```

To provision the initial production administrator account (never use `seed-demo` in production):

```bash
docker compose exec backend python -m app.cli create-admin \
  --username admin \
  --email admin@example.com
```

---

## 7. Docker Deployment Commands

```bash
# Build and start all services in detached mode
docker compose up -d --build

# Verify running containers and health status
docker compose ps
```

Note on workers: Keep `uvicorn` at **1 worker** (`--port 8000`) because rate limiting is currently in-memory per process.

---

## 8. HTTPS Configuration

The `frontend` Nginx container listens on `127.0.0.1:5173:80` and proxies `/api/` to `backend:8000` over the internal Docker network. Place a TLS-terminating reverse proxy in front of `127.0.0.1:5173`.

Example **Caddyfile** (automatic Let's Encrypt TLS + HTTP->HTTPS redirect):

```caddyfile
aegentix.example.com {
    reverse_proxy 127.0.0.1:5173
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
    }
}
```

Firewall recommendation (`ufw`):

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

---

## 9. LLM Provider Configuration

- **Ollama:** Set `LLM_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://<private-ollama-host>:11434`, `OLLAMA_MODEL=qwen3:4b`, `LLM_REASONING=false`.
- **Google Gemini:** Set `LLM_PROVIDER=gemini`, `GEMINI_API_KEY=<secret>`, `GEMINI_MODEL=gemini-3.5-flash-lite`.
- API keys are read only by the backend and never exposed to the browser.

---

## 10. Health Verification

```bash
# Internal/loopback API & database health check
curl -fsS http://127.0.0.1:8000/api/v1/health

# Public HTTPS health check through reverse proxy
curl -fsS https://aegentix.example.com/api/v1/health
```

Expected response: `{"status":"ok","app":"AEGENTIX","version":"0.1.0","database":"ok"}`.

---

## 11. Backup Commands

Create a compressed, timestamped PostgreSQL logical backup:

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-aegentix}" -d "${POSTGRES_DB:-aegentix}" \
  --format=custom --compress=9 > "backups/aegentix_$(date +%Y%m%d_%H%M%S).dump"
```

---

## 12. Restore Commands

Restore into a clean or target database (stop `backend` first to prevent concurrent writes):

```bash
docker compose stop backend
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-aegentix}" -d "${POSTGRES_DB:-aegentix}" \
  --clean --if-exists < backups/aegentix_YYYYMMDD_HHMMSS.dump
docker compose start backend
```

---

## 13. Log Inspection

```bash
# Follow all service logs
docker compose logs -f --tail=100

# Backend application logs only
docker compose logs -f --tail=100 backend

# Nginx access/error logs
docker compose logs -f --tail=100 frontend
```

Application logs omit passwords, hashes, JWTs, API keys, and reset tokens.

---

## 14. Troubleshooting

- **Startup fails with `JWT_SECRET_KEY` or `SQLite` error:** Verify `.env` sets `ENVIRONMENT=production`, a non-placeholder `JWT_SECRET_KEY` (>= 32 chars), and a PostgreSQL `DATABASE_URL`.
- **403 `CSRF_VALIDATION_FAILED` on browser POST/PATCH:** Ensure `CORS_ORIGINS` matches the exact browser HTTPS origin (scheme + host + port) and `COOKIE_SECURE=true` is served over HTTPS.
- **LLM timeouts or unavailable:** Verify `OLLAMA_BASE_URL` is reachable from inside the `backend` container (`docker compose exec backend python -c "..."`) or check `GEMINI_API_KEY`.

---

## 15. Rollback Procedure

1. Stop the updated containers:
   ```bash
   docker compose down
   ```
2. Check out the previous known-good Git tag/commit.
3. If a schema migration must be reversed, restore the pre-deployment `pg_dump` backup (Section 12) or run `alembic downgrade <revision>`.
4. Rebuild and start:
   ```bash
   docker compose up -d --build
   ```
