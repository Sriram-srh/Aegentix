#requires -Version 5.1
<#
.SYNOPSIS
  Start the AEGENTIX backend (uvicorn --reload) and frontend (Vite) for native local development.

.DESCRIPTION
  Requires backend/.venv (requirements-dev.txt installed), frontend/node_modules
  (npm install), a running PostgreSQL database migrated with scripts/seed.ps1 and a
  configured .env (copy .env.example). Start Ollama separately if you want real model
  inference. For the containerised stack use `docker compose up --build` instead.
#>
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$python = Join-Path $backend '.venv\Scripts\python.exe'

if (-not (Test-Path $python)) {
    throw "Backend virtual environment not found at backend/.venv. Follow the README setup steps first."
}
if (-not (Test-Path (Join-Path $backend 'app\asgi.py'))) {
    throw "Backend sources not found. Run this script from the repository scripts/ directory."
}
if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
    throw "Frontend dependencies not installed. Run 'npm install' inside frontend/ first."
}
if (-not (Test-Path (Join-Path $root '.env')) -and -not (Test-Path (Join-Path $backend '.env'))) {
    Write-Warning "No .env file found at the repository root or backend/.env. Copy .env.example to .env and set secrets first."
}

Write-Host 'Starting AEGENTIX backend on http://127.0.0.1:8000 and frontend on http://localhost:5173 ...'
$backendProc = Start-Process -FilePath $python `
    -ArgumentList '-m', 'uvicorn', 'app.asgi:app', '--host', '127.0.0.1', '--port', '8000', '--reload' `
    -WorkingDirectory $backend -PassThru
$frontendProc = Start-Process -FilePath 'npm.cmd' `
    -ArgumentList 'run', 'dev' `
    -WorkingDirectory $frontend -PassThru

Write-Host "Backend PID: $($backendProc.Id)  |  Frontend PID: $($frontendProc.Id)"
Write-Host 'Press Ctrl+C to stop both processes.'

try {
    Wait-Process -Id $backendProc.Id, $frontendProc.Id
}
finally {
    foreach ($proc in @($backendProc, $frontendProc)) {
        if ($null -ne $proc -and -not $proc.HasExited) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
