#!/usr/bin/env bash
# Run the frontend Playwright end-to-end suite.
# Requires frontend/node_modules (npm install) and the Playwright Chromium browser
# (npx playwright install chromium). The suite mocks API responses at the browser
# layer, so it does not need a live backend or LLM.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND="$ROOT/frontend"

if [ ! -d "$FRONTEND/node_modules" ]; then
    echo "Frontend dependencies not installed. Run 'npm install' inside frontend/ first." >&2
    exit 1
fi

cd "$FRONTEND"
npm run test:e2e -- "$@"
