# AEGENTIX Frontend

React 18 + TypeScript + Vite + Tailwind CSS console for the AEGENTIX secure AI agent
platform. The visual direction is **Signed Operations**: warm paper stock, ink rules,
sealed approval dossiers, stamp marks, monospace ledger identifiers and restrained
rust/teal accents, with light and dark themes.

The frontend is a thin, role-aware presentation layer. It never holds tokens in
`localStorage` or `sessionStorage`, never decides permissions on its own, and never
executes tools directly. Every action is confirmed by the FastAPI backend through the
HttpOnly cookie session, the double-submit CSRF header, and the policy/approval engine.

## Pages

| Route                                     | Page                                                                         | Access                              |
| ----------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------- |
| `/login`, `/register`                     | Sign in / Create account                                                     | Public                              |
| `/`                                       | Dashboard (role-scoped metrics, recent executions, approval queue summary)   | Any signed-in role                  |
| `/agent`                                  | Agent Chat (conversation thread, tool trace, approval parking)               | Any signed-in role                  |
| `/approvals`                              | Pending Approvals (queue + sealed dossier, approve/reject with confirmation) | `ADMIN`, `OPERATOR`                 |
| `/tools`                                  | Tool Management (registry; enable/disable switches for administrators only)  | Any role to view; `ADMIN` to change |
| `/executions`, `/executions/:executionId` | Execution History and trace detail                                           | Any signed-in role (own executions) |
| `/audit`                                  | Audit Logs with filters                                                      | `ADMIN`                             |
| `/users`                                  | User & Role Management                                                       | `ADMIN`                             |
| `/settings`                               | Public runtime settings, health and access summary                           | Any signed-in role                  |

Route guards show an explicit denial page (`Reviewer access required` /
`Administrator access required`) instead of silently redirecting; the backend enforces
the same rules on every endpoint.

## Prerequisites

- Node.js 20+ and npm (developed with Node 24 / npm 11)
- For the live console: a running AEGENTIX backend on `http://127.0.0.1:8000` (see the
  repository root `README.md`)

## Local development

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Vite proxies `/api` to `http://127.0.0.1:8000` with `changeOrigin: false`, so the
browser `Origin` (`http://localhost:5173`) is forwarded untouched and matches the
backend's CORS/CSRF allowlist. Use `http://localhost:5173` (or `127.0.0.1:5173`)
consistently for cookie sessions.

## Configuration

The API base is relative (`/api/v1`), so the same production bundle works behind the
Vite dev proxy and behind the nginx container proxy. There are no privileged build-time
secrets and no `.env` file is required for the frontend.

## Scripts

| Command                           | Purpose                                                              |
| --------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                     | Vite dev server on port 5173 (strict) with `/api` proxy              |
| `npm run build`                   | `tsc -b && vite build` into `dist/`                                  |
| `npm run preview`                 | Serve the production bundle locally on port 5173 with the same proxy |
| `npm run typecheck`               | Strict TypeScript project build check (`tsc -b`)                     |
| `npm run lint`                    | ESLint 9 over `src`, configs (e2e is typechecked but not linted)     |
| `npm run format` / `format:check` | Prettier over sources, e2e specs and configs                         |
| `npm run test`                    | Vitest + React Testing Library unit/component tests                  |
| `npm run test:e2e`                | Playwright Chromium end-to-end suite with a stateful mocked API      |

### Unit and component tests

```bash
npm run test
```

Vitest (`jsdom`, `src/test/setup.ts`) renders pages with mocked service modules and
covers auth forms, dashboard, agent chat, approvals, tools, users, executions, audit
logs, settings, API client error/CSRF handling and role-based routing. 14 files / 79
tests pass in the reference environment.

### End-to-end tests

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright starts `npm run dev` automatically (reusing an existing server locally) and
intercepts `**/api/v1/**` with the in-memory backend in `e2e/mock-backend.ts`. The mock
enforces the documented auth, CSRF, role and pagination rules and simulates approval
conflicts, so the suite needs no PostgreSQL, backend or Ollama. Specs cover:

- `auth.spec.ts` — sign-in redirect, invalid credentials, reload persistence, CSRF
  logout, registration as viewer
- `agent.spec.ts` — chat round-trip, deletion parked for approval, rate-limit errors,
  session history
- `approvals.spec.ts` — approve-and-execute once, rejection, 409 conflict resync,
  self-approval block, empty queue, dossier metadata
- `admin.spec.ts` — tool enable/disable confirmation, role change review, audit
  filter, execution status filter and trace detail
- `rbac.spec.ts` — viewer/operator/admin navigation and route denials, not-found
- `dashboard-settings.spec.ts` — role-scoped dashboard, public settings/health, theme
  persistence

28 tests pass in the reference environment after `npx playwright install chromium`.

## Production build and container

```bash
npm run build        # dist/
docker build -t aegentix-frontend .   # multi-stage Node build -> nginx 1.27 alpine
```

`Dockerfile` compiles `tsconfig.app.json` and bundles with Vite, copies `dist/` into
nginx, and serves the SPA on port 80. `nginx.conf` provides:

- history-mode fallback (`try_files ... /index.html`) for React Router routes
- `/api/` reverse proxy to `http://backend:8000` preserving the browser `Host`, with a
  30 min read timeout to cover slow CPU-only model turns (raise it if you enable thinking
  for long multi-step tasks; see `docs/operations.md` §3.4)
- conservative security headers (CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and
  permissions policies)
- immutable caching for hashed `/assets/` and `no-cache` for `index.html`

The root `docker-compose.yml` maps the container to `http://localhost:5173` and waits
for the backend healthcheck. Docker was not available in the environment where this
frontend was finished, so the image and compose stack are reviewed configuration that
still need a first `docker compose up --build` run on a machine with Docker.

## Structure

```text
src/
  api/          fetch client (credentials, CSRF header, structured errors)
  services/     typed endpoint wrappers
  types/        shared TypeScript API models
  context/      Auth, Theme, Toast providers
  hooks/        useAuth, useTheme, usePolling, useNow, useToast
  layouts/      AuthLayout, AppLayout, Sidebar, Topbar, role-aware nav
  components/   common, chat, approvals, tools, executions, users, dashboard
  pages/        route-level screens
  utils/        formatting, error messages, labels, markdown
  test/         Vitest setup, render helpers, fixtures
e2e/            Playwright specs and stateful API mock
```

## Security notes

- Authentication uses the backend's HttpOnly cookie; the CSRF token returned by
  login/`/auth/me` is kept in memory (readable-cookie fallback) and sent as
  `X-CSRF-Token` on unsafe requests.
- The UI hides inaccessible actions, but hiding is only cosmetic: the backend
  independently enforces roles, tool permissions, approval rules and record ownership.
- Approval dialogs restate the exact action, payload hash and consequences. A conflict
  (expired/already decided) is surfaced as a failure and the queue/dossier are
  re-fetched; nothing is reported as executed.
- Model output is never treated as authorization. Reports from the agent are
  untrusted text rendered safely without raw HTML.
