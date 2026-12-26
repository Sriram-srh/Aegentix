#requires -Version 5.1
<#
.SYNOPSIS
  Seed opt-in mock users, sample records and knowledge articles for local testing.

.DESCRIPTION
  Runs `python -m app.cli seed-demo` from the backend virtual environment.
  The command refuses to run when ENVIRONMENT=production and prompts for one
  shared password for the demo accounts (or pipe it with --password-stdin).
  Re-running is idempotent: existing items are left unchanged and no password
  is stored in the repository.
#>
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$python = Join-Path $backend '.venv\Scripts\python.exe'

if (-not (Test-Path $python)) {
    throw "Backend virtual environment not found at backend/.venv. Follow the README setup steps first."
}

$code = 1
Push-Location $backend
try {
    & $python -m app.cli seed-demo @args
    $code = $LASTEXITCODE
}
finally {
    Pop-Location
}
exit $code
