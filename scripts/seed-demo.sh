#!/usr/bin/env bash
# Seed opt-in mock users, sample records and knowledge articles for local testing.
# Refuses ENVIRONMENT=production; prompts for one shared demo password (or pass
# --password-stdin). Re-running is idempotent and leaves existing items unchanged.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
cd "$BACKEND"

if [ -x ".venv/Scripts/python.exe" ]; then
    PYTHON=".venv/Scripts/python.exe"
elif [ -x ".venv/bin/python" ]; then
    PYTHON=".venv/bin/python"
else
    echo "Backend virtual environment not found at backend/.venv. Follow the README setup steps first." >&2
    exit 1
fi

exec "$PYTHON" -m app.cli seed-demo "$@"
