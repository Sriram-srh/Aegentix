#requires -Version 5.1
<#
.SYNOPSIS
  Apply database migrations and seed the AEGENTIX tool registry and knowledge base.

.DESCRIPTION
  Runs `alembic upgrade head` and `python -m app.cli seed` using the backend virtual
  environment. Configuration comes from the environment and from .env (backend/.env
  or ../.env), so copy .env.example to .env first (or set DATABASE_URL,
  MIGRATION_DATABASE_URL and JWT_SECRET_KEY in the environment).

  Seeding is idempotent: it inserts missing knowledge articles and tool rows and
  never overwrites an administrator's enable/disable toggle.
#>
# Native commands (alembic) log to stderr; Windows PowerShell 5.1 would turn that into a
# terminating error under 'Stop'. Use 'Continue' and rely on explicit exit-code checks.
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$python = Join-Path $backend '.venv\Scripts\python.exe'
$alembic = Join-Path $backend '.venv\Scripts\alembic.exe'

if (-not (Test-Path $python) -or -not (Test-Path $alembic)) {
    throw "Backend virtual environment not found at backend/.venv. Follow the README setup steps first."
}

Push-Location $backend
try {
    & $alembic upgrade head
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    & $python -m app.cli seed
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host ''
    Write-Host 'Next step: create the first administrator account (registration only creates VIEWERs):'
    Write-Host '  cd backend'
    Write-Host '  .venv\Scripts\python.exe -m app.cli create-admin --username admin --email admin@example.com'
}
finally {
    Pop-Location
}
