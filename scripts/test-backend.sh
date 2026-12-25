#!/usr/bin/env bash
# Lint and run the AEGENTIX backend test suite (ruff + pytest).
#
# Integration tests require a reachable PostgreSQL test database. By default the suite
# uses postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test; override with
# AEGENTIX_TEST_DATABASE_URL. The test DB user must be able to bypass audit triggers
# during fixture cleanup (a superuser is).
#
# Usage: scripts/test-backend.sh [--no-lint] [pytest args...]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
cd "$BACKEND"

if [ -x ".venv/Scripts/python.exe" ]; then
    PYTHON=".venv/Scripts/python.exe"
    RUFF=".venv/Scripts/ruff.exe"
elif [ -x ".venv/bin/python" ]; then
    PYTHON=".venv/bin/python"
    RUFF=".venv/bin/ruff"
else
    echo "Backend virtual environment not found at backend/.venv. Follow the README setup steps first." >&2
    exit 1
fi

RUN_LINT=1
if [ "${1:-}" = "--no-lint" ]; then
    RUN_LINT=0
    shift
fi

if [ "$RUN_LINT" -eq 1 ]; then
    "$RUFF" check app tests
fi

"$PYTHON" -m pytest "$@"
