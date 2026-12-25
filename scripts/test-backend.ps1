#requires -Version 5.1
<#
.SYNOPSIS
  Lint and run the AEGENTIX backend test suite (pytest + ruff).

.DESCRIPTION
  Integration tests require a reachable PostgreSQL test database. By default the suite
  uses the local portable cluster at postgresql+psycopg://postgres@127.0.0.1:55432/aegentix_test;
  override with the AEGENTIX_TEST_DATABASE_URL environment variable. The test database
  user must be allowed to bypass audit triggers during fixture cleanup (a superuser is).

  Extra arguments are passed to pytest, e.g.:
    .\scripts\test-backend.ps1 tests\unit -q
    .\scripts\test-backend.ps1 -NoLint
#>
param(
    [switch]$NoLint,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$PytestArgs
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$python = Join-Path $backend '.venv\Scripts\python.exe'
$ruff = Join-Path $backend '.venv\Scripts\ruff.exe'

if (-not (Test-Path $python)) {
    throw "Backend virtual environment not found at backend/.venv. Follow the README setup steps first."
}

Push-Location $backend
try {
    if (-not $NoLint) {
        & $ruff check app tests
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    & $python -m pytest @PytestArgs
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
