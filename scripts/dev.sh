#!/usr/bin/env bash
# Start the AEGENTIX backend (uvicorn --reload) and frontend (Vite) natively.
# Requires backend/.venv (requirements-dev.txt), frontend/node_modules (npm install),
# a running PostgreSQL database migrated + seeded (scripts/seed.sh) and a .env file.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"

if [ -x "$BACKEND/.venv/Scripts/python.exe" ]; then
    PYTHON="$BACKEND/.venv/Scripts/python.exe"
elif [ -x "$BACKEND/.venv/bin/python" ]; then
    PYTHON="$BACKEND/.venv/bin/python"
else
    echo "Backend virtual environment not found at backend/.venv. Follow the README setup steps first." >&2
    exit 1
fi

if [ ! -d "$FRONTEND/node_modules" ]; then
    echo "Frontend dependencies not installed. Run 'npm install' inside frontend/ first." >&2
    exit 1
fi

if [ ! -f "$ROOT/.env" ] && [ ! -f "$BACKEND/.env" ]; then
    echo "Warning: no .env file found at the repository root or backend/.env. Copy .env.example to .env and set secrets first." >&2
fi

echo "Starting AEGENTIX backend on http://127.0.0.1:8000 and frontend on http://localhost:5173 ..."
trap 'trap - EXIT INT TERM; kill 0 2>/dev/null || true' EXIT INT TERM

(cd "$BACKEND" && "$PYTHON" -m uvicorn app.asgi:app --host 127.0.0.1 --port 8000 --reload) &
(cd "$FRONTEND" && npm run dev) &

wait
