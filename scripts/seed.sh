#!/usr/bin/env bash
# Apply database migrations and seed the AEGENTIX tool registry and shared knowledge base.
# Configuration comes from the environment and from .env (backend/.env or ../.env).
# Seeding is idempotent and never overwrites an administrator's tool enable/disable toggle.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
cd "$BACKEND"

if [ -x ".venv/Scripts/python.exe" ]; then
    PYTHON=".venv/Scripts/python.exe"
    ALEMBIC=".venv/Scripts/alembic.exe"
elif [ -x ".venv/bin/python" ]; then
    PYTHON=".venv/bin/python"
    ALEMBIC=".venv/bin/alembic"
else
    echo "Backend virtual environment not found at backend/.venv. Follow the README setup steps first." >&2
    exit 1
fi

"$ALEMBIC" upgrade head
"$PYTHON" -m app.cli seed

echo
echo "Next step: create the first administrator account (registration only creates VIEWERs):"
echo "  cd backend"
echo "  $PYTHON -m app.cli create-admin --username admin --email admin@example.com"
