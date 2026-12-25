#requires -Version 5.1
<#
.SYNOPSIS
  Run the frontend Playwright end-to-end suite.

.DESCRIPTION
  Requires frontend/node_modules (npm install) and the Playwright Chromium browser
  (npx playwright install chromium). The suite mocks API responses at the browser
  layer, so it does not need a live backend or LLM. Playwright starts the Vite dev
  server automatically (see frontend/playwright.config.ts).
#>
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'

if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
    throw "Frontend dependencies not installed. Run 'npm install' inside frontend/ first."
}

Push-Location $frontend
try {
    & npm.cmd run test:e2e @args
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
