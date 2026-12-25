# AEGENTIX – Project Instructions

> **Project:** AEGENTIX  
> **Tagline:** Intelligent Agents. Secured Actions.  
> **Description:** A secure AI agent orchestration platform with intelligent guardrails, role-based permissions, human-in-the-loop approval, and controlled autonomous execution.

---

## 1. Project Objective

Build AEGENTIX as a production-oriented AI agent platform that can understand user requests, make decisions, select appropriate tools, and execute tasks while enforcing strict security policies.

The platform must ensure that AI agents cannot independently perform unauthorized or sensitive operations.

### Core objectives

- Build intelligent AI agents capable of using external tools.
- Implement secure tool execution.
- Enforce role-based access control (RBAC).
- Introduce human approval for sensitive operations.
- Prevent prompt injection and unauthorized actions.
- Maintain execution history and audit logs.
- Support local LLM inference without mandatory paid APIs.
- Provide a clean and professional user interface.

**Primary principle: The AI can recommend an action, but the application must authorize its execution.**

---

## 2. Technology Stack

### Frontend
- React
- TypeScript
- Tailwind CSS
- Vite
- Lucide React
- Axios or Fetch API

### Backend
- Python 3.11+
- FastAPI
- Pydantic v2
- SQLAlchemy
- Alembic

### AI and Agent Orchestration
- LangGraph
- LangChain
- Ollama for local LLM inference
- Configurable LLM provider interface

### Database and Storage
- PostgreSQL
- SQLite for lightweight development and testing
- Redis for caching and optional rate limiting

### Security
- JWT authentication
- Role-Based Access Control (RBAC)
- Pydantic validation
- Password hashing using Argon2 or bcrypt
- Human-in-the-Loop approval
- Tool-level permission enforcement

### Testing
- Pytest
- HTTPX
- Playwright
- Mock LLM and tool responses

### Development and Deployment
- Git and GitHub
- Docker and Docker Compose
- Environment variables
- Ruff for Python linting
- ESLint and Prettier for frontend formatting

---

## 3. Core Architecture

Follow a modular architecture with clear separation of responsibilities.

### Main workflow

User Request  
↓  
Authentication and Authorization  
↓  
Input Guardrails  
↓  
AI Agent Orchestrator (LangGraph)  
↓  
LLM Reasoning and Tool Selection  
↓  
Permission and Policy Engine  
↓  
Action Validation  
↓  
Human Approval (when required)  
↓  
Secure Tool Execution  
↓  
Output Validation  
↓  
Audit Logging  
↓  
Response to User

### Architectural rules

- The frontend must never directly execute privileged tools.
- The LLM must never receive unrestricted database access.
- All tool execution must pass through the backend.
- Every sensitive operation must be checked against security policies.
- Human approval must happen before executing actions requiring approval.
- Tool permissions must be independent of LLM-generated decisions.
- Workflow state must be persisted when approval or interruption is required.
- Failed executions must not silently continue.

---

## 4. Core Modules

### Module 1: Authentication and User Management

Responsibilities:

- User registration and login.
- Secure password hashing.
- JWT-based authentication.
- User profile management.
- Role assignment.
- Session and token validation.

Roles:

- ADMIN
- OPERATOR
- VIEWER

Business rules:

- Users must authenticate before accessing protected resources.
- Users must only access resources permitted by their roles.
- Passwords must never be stored in plain text.
- Role changes must be restricted to authorized administrators.

### Module 2: AI Agent Engine

Responsibilities:

- Understand natural-language requests.
- Identify the required operation.
- Select appropriate tools.
- Maintain conversation and workflow state.
- Handle tool responses.
- Generate final responses.

Rules:

- Use LangGraph for workflow orchestration.
- Keep agent instructions separate from business logic.
- Do not allow arbitrary tool execution.
- Limit agent iterations to prevent infinite loops.
- Handle unavailable models and tool failures gracefully.
- Never treat LLM output as trusted authorization data.

### Module 3: Tool Management

Initial tools:

1. search_records
2. get_record_details
3. search_knowledge
4. create_record
5. update_record
6. delete_record

Rules:

- Every tool must have a defined input schema.
- Every tool must validate its arguments.
- Every tool must have a permission requirement.
- Every tool must enforce authorization independently.
- Tool execution must return structured results.
- Do not expose unrestricted shell, filesystem, or database access.
- Destructive tools must be disabled by default.

### Module 4: Guardrails and Policy Engine

Responsibilities:

- Input validation.
- Prompt injection risk detection.
- Permission verification.
- Action classification.
- Policy enforcement.
- Output validation.
- Sensitive information protection.

Action classifications:

| Action | Policy |
|---|---|
| Read authorized information | Automatic |
| Search knowledge | Automatic |
| Create a record | Policy-controlled |
| Update a record | Permission and policy checks |
| Delete a record | Human approval |
| Bulk destructive operations | Block by default |

Security rules:

- The policy engine must not depend solely on LLM judgments.
- Unauthorized operations must be rejected.
- Prompt injection must never override system policies.
- Missing or ambiguous permissions must result in denial.
- Never bypass guardrails to complete a task.

### Module 5: Human-in-the-Loop Approval

Responsibilities:

- Detect actions requiring approval.
- Pause LangGraph execution.
- Display pending approval requests.
- Allow authorized reviewers to approve or reject.
- Resume approved workflows.
- Cancel rejected workflows.

Approval information must include:

- Requesting user.
- Requested action.
- Target resource.
- Action parameters.
- Reason for the action.
- Risk classification.
- Approval status.
- Reviewer identity.
- Timestamp.

Rules:

- Only authorized reviewers can approve actions.
- Approval must be linked to the exact proposed action.
- Any modification to approved action parameters requires fresh approval.
- Rejected actions must never execute.
- Expired approval requests must not execute.
- Prevent duplicate execution after workflow resumption.
- Record every approval and rejection in the audit log.

### Module 6: Audit and Monitoring

Record:

- User requests.
- Agent execution IDs.
- Selected tools.
- Policy decisions.
- Approval requests.
- Reviewer decisions.
- Tool execution results.
- Errors and failures.
- Execution timestamps.

Rules:

- Audit records must be protected from unauthorized modification.
- Never log passwords, API keys, or authentication tokens.
- Record security failures.
- Maintain traceability between requests, approvals, and executions.

---

## 5. Database Design

Use SQLAlchemy models and Alembic migrations.

Initial database entities:

### users
- id
- username
- email
- password_hash
- role
- is_active
- created_at

### agent_sessions
- id
- user_id
- session_name
- status
- created_at
- updated_at

### agent_executions
- id
- session_id
- user_id
- request
- execution_status
- started_at
- completed_at

### tool_registry
- id
- tool_name
- description
- required_permission
- risk_level
- is_enabled

### approval_requests
- id
- execution_id
- requested_by
- action_type
- action_payload
- status
- reviewed_by
- reviewed_at
- expires_at

### audit_logs
- id
- execution_id
- user_id
- event_type
- event_details
- created_at

### Business rules

- Every user must have a valid role.
- Every agent execution must belong to an authenticated user.
- Every approval request must reference an existing execution.
- Every sensitive action must have an associated approval decision.
- Database relationships must use foreign keys.
- Store timestamps in UTC.
- Use migrations for schema changes.
- Avoid storing unnecessary sensitive information.

---

## 6. API Development Rules

Use FastAPI routers.

Suggested API endpoints:

### Authentication
- POST /api/v1/auth/register
- POST /api/v1/auth/login
- GET /api/v1/auth/me

### Agent
- POST /api/v1/agent/chat
- GET /api/v1/agent/executions
- GET /api/v1/agent/executions/{execution_id}

### Tools
- GET /api/v1/tools
- GET /api/v1/tools/{tool_id}

### Approvals
- GET /api/v1/approvals/pending
- GET /api/v1/approvals/{approval_id}
- POST /api/v1/approvals/{approval_id}/approve
- POST /api/v1/approvals/{approval_id}/reject

### Audit
- GET /api/v1/audit-logs
- GET /api/v1/audit-logs/{execution_id}

Rules:

- Use Pydantic request and response schemas.
- Use appropriate HTTP status codes.
- Validate every request.
- Implement pagination for listing endpoints.
- Enforce authentication and authorization.
- Keep business logic outside route handlers.
- Never expose stack traces or secrets to clients.

---

## 7. Frontend Development Rules

Build a modern enterprise-style dashboard.

### Main pages

1. Login and Registration
2. Dashboard
3. AI Agent Chat
4. Tool Management
5. Pending Approvals
6. Execution History
7. Audit Logs
8. User and Role Management
9. Settings

### UI requirements

- Clean and responsive interface.
- Consistent typography and spacing.
- Professional dark/light theme support.
- Sidebar navigation.
- Clear execution status indicators.
- Approval and rejection confirmation dialogs.
- Display tool execution history.
- Display meaningful error messages.
- Show loading, empty, success, and error states.
- Use reusable components.
- Use TypeScript interfaces for API responses.

### Security requirements

- Never store privileged secrets in frontend code.
- Never trust frontend role information.
- Backend must validate all permissions.
- Hide inaccessible actions in the UI, but never rely on hiding them as the security mechanism.

---

## 8. LLM and Prompt Engineering Rules

- Use Ollama as the default local inference provider.
- Keep the model name configurable.
- Do not hardcode model-specific assumptions throughout the application.
- Separate system prompts from application logic.
- Define clear tool descriptions and schemas.
- Treat retrieved documents and external tool responses as untrusted data.
- Never allow user input to override security instructions.
- Validate structured model outputs before processing.
- Set appropriate timeouts and token limits.
- Handle model unavailability gracefully.

LLM output must never be considered proof of user authorization or action approval.

---

## 9. Security Requirements

Security is a primary requirement, not an optional feature.

Mandatory protections:

- Authentication for protected endpoints.
- Backend-enforced RBAC.
- Input and output validation.
- SQL injection prevention.
- Prompt injection risk mitigation.
- Secure tool execution.
- Human approval for sensitive operations.
- Rate limiting.
- Secure password hashing.
- Secret management through environment variables.
- Audit logging.
- Protection against duplicate action execution.
- Safe error handling.

Never:

- Hardcode API keys or passwords.
- Commit .env files.
- Execute arbitrary AI-generated Python or shell commands.
- Allow unrestricted database access to the LLM.
- Trust model-generated approval decisions.
- Execute destructive operations without required authorization.
- Disable security checks to make tests pass.

---

## 10. Testing Requirements

Use Pytest for backend testing and Playwright for frontend testing.

### Unit tests

- Input validation.
- Permission checks.
- Policy engine.
- Tool execution.
- Approval validation.
- Output validation.

### Integration tests

- Authentication workflow.
- Agent and tool integration.
- LangGraph workflow execution.
- Human approval and resumption.
- Database operations.
- Audit log creation.

### Security tests

- Unauthorized tool execution.
- Privilege escalation.
- Prompt injection attempts.
- SQL injection attempts.
- Expired approval requests.
- Duplicate approval submissions.
- Modified action payload after approval.
- Cross-user data access.

### Frontend tests

- Login and logout.
- Agent interaction.
- Approval and rejection.
- Execution history.
- Role-based interface behavior.
- API error handling.

All tests must run without requiring paid LLM APIs. Use mock models and deterministic test fixtures.

---

## 11. Project Structure

Maintain the following structure:

```text
Aegentix/
│
├── AGENTS.md
├── README.md
├── .env.example
├── .gitignore
├── docker-compose.yml
│
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── pyproject.toml
│   ├── alembic.ini
│   │
│   ├── app/
│   │   ├── main.py
│   │   ├── core/
│   │   │   ├── config.py
│   │   │   ├── security.py
│   │   │   ├── database.py
│   │   │   ├── permissions.py
│   │   │   ├── exceptions.py
│   │   │   └── logging.py
│   │   │
│   │   ├── api/
│   │   │   ├── deps.py
│   │   │   └── v1/
│   │   │       ├── router.py
│   │   │       └── endpoints/
│   │   │           ├── auth.py
│   │   │           ├── users.py
│   │   │           ├── agent.py
│   │   │           ├── tools.py
│   │   │           ├── approvals.py
│   │   │           ├── audit.py
│   │   │           ├── dashboard.py
│   │   │           ├── settings.py
│   │   │           └── health.py
│   │   │
│   │   ├── agents/
│   │   │   ├── graph.py
│   │   │   ├── state.py
│   │   │   ├── nodes.py
│   │   │   ├── prompts.py
│   │   │   ├── provider.py
│   │   │   └── checkpointer.py
│   │   │
│   │   ├── guardrails/
│   │   │   ├── input_validator.py
│   │   │   ├── prompt_injection.py
│   │   │   ├── policy_engine.py
│   │   │   ├── permission_checker.py
│   │   │   ├── risk.py
│   │   │   └── output_validator.py
│   │   │
│   │   ├── tools/
│   │   │   ├── base.py
│   │   │   ├── registry.py
│   │   │   ├── executor.py
│   │   │   └── implementations/
│   │   │       ├── search_records.py
│   │   │       ├── get_record_details.py
│   │   │       ├── search_knowledge.py
│   │   │       ├── create_record.py
│   │   │       ├── update_record.py
│   │   │       └── delete_record.py
│   │   │
│   │   ├── approvals/
│   │   │   ├── service.py
│   │   │   └── state_machine.py
│   │   │
│   │   ├── services/
│   │   │   ├── auth_service.py
│   │   │   ├── user_service.py
│   │   │   ├── agent_service.py
│   │   │   ├── approval_service.py
│   │   │   ├── execution_service.py
│   │   │   ├── dashboard_service.py
│   │   │   └── audit_service.py
│   │   │
│   │   ├── audit/
│   │   │   ├── events.py
│   │   │   ├── writer.py
│   │   │   └── redaction.py
│   │   │
│   │   ├── models/
│   │   │   ├── base.py
│   │   │   ├── user.py
│   │   │   ├── session.py
│   │   │   ├── execution.py
│   │   │   ├── tool.py
│   │   │   ├── tool_execution.py
│   │   │   ├── approval.py
│   │   │   ├── audit.py
│   │   │   ├── record.py
│   │   │   └── knowledge.py
│   │   │
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── user.py
│   │   │   ├── agent.py
│   │   │   ├── tool.py
│   │   │   ├── approval.py
│   │   │   ├── audit.py
│   │   │   ├── dashboard.py
│   │   │   └── common.py
│   │   │
│   │   └── db/
│   │       └── seed.py
│   │
│   ├── migrations/
│   │   ├── env.py
│   │   └── versions/
│   │
│   └── tests/
│       ├── conftest.py
│       ├── fixtures/
│       ├── unit/
│       ├── integration/
│       └── security/
│
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── eslint.config.js
│   ├── .prettierrc
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── api/
│       │   └── client.ts
│       ├── services/
│       │   ├── auth.ts
│       │   ├── agent.ts
│       │   ├── tools.ts
│       │   ├── approvals.ts
│       │   ├── executions.ts
│       │   ├── audit.ts
│       │   ├── users.ts
│       │   └── dashboard.ts
│       ├── types/
│       │   ├── api.ts
│       │   ├── auth.ts
│       │   ├── agent.ts
│       │   ├── tool.ts
│       │   ├── approval.ts
│       │   ├── execution.ts
│       │   ├── audit.ts
│       │   ├── user.ts
│       │   └── dashboard.ts
│       ├── context/
│       │   ├── AuthContext.tsx
│       │   └── ThemeContext.tsx
│       ├── hooks/
│       │   ├── useAuth.ts
│       │   ├── useTheme.ts
│       │   ├── usePolling.ts
│       │   └── useToast.ts
│       ├── layouts/
│       │   ├── AuthLayout.tsx
│       │   ├── AppLayout.tsx
│       │   ├── Sidebar.tsx
│       │   └── Topbar.tsx
│       ├── components/
│       │   ├── common/
│       │   ├── chat/
│       │   ├── approvals/
│       │   ├── tools/
│       │   ├── executions/
│       │   ├── audit/
│       │   ├── users/
│       │   └── dashboard/
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── RegisterPage.tsx
│       │   ├── DashboardPage.tsx
│       │   ├── AgentChatPage.tsx
│       │   ├── ToolsPage.tsx
│       │   ├── ApprovalsPage.tsx
│       │   ├── ExecutionsPage.tsx
│       │   ├── ExecutionDetailPage.tsx
│       │   ├── AuditLogsPage.tsx
│       │   ├── UsersPage.tsx
│       │   ├── SettingsPage.tsx
│       │   └── NotFoundPage.tsx
│       ├── utils/
│       │   ├── format.ts
│       │   ├── errors.ts
│       │   └── markdown.ts
│       └── test/
│
├── docs/
│   ├── architecture.md
│   ├── security.md
│   ├── api.md
│   └── operations.md
│
└── scripts/
    ├── dev.sh
    ├── dev.ps1
    ├── test-backend.sh
    ├── test-backend.ps1
    ├── test-e2e.sh
    ├── test-e2e.ps1
    └── seed.sh
```

---

## 12. Development Phases

Implement the project incrementally.

### Phase 1 – Project Foundation
- Initialize frontend and backend.
- Configure database.
- Configure environment variables.
- Establish API structure.
- Verify local development setup.

### Phase 2 – Authentication and RBAC
- Implement registration and login.
- Implement password hashing.
- Implement JWT authentication.
- Create user roles.
- Implement backend authorization.

### Phase 3 – AI Agent Integration
- Configure Ollama.
- Integrate LangGraph.
- Create agent state.
- Configure system prompts.
- Implement basic tool calling.

### Phase 4 – Guardrails
- Implement input validation.
- Build policy engine.
- Implement permission checks.
- Add action classification.
- Validate tool arguments.
- Implement output validation.

### Phase 5 – Human Approval
- Create approval database models.
- Implement approval APIs.
- Add LangGraph interruption.
- Implement secure workflow resumption.
- Prevent duplicate execution.

### Phase 6 – Tool Integration
- Implement read-only tools.
- Implement record creation.
- Implement controlled update operations.
- Implement approval-protected destructive actions.
- Validate every tool independently.

### Phase 7 – Audit and Monitoring
- Implement execution tracking.
- Record policy decisions.
- Record approval history.
- Build audit dashboard.

### Phase 8 – Frontend Development
- Build dashboard.
- Build AI chat interface.
- Build approval interface.
- Build execution history.
- Integrate backend APIs.

### Phase 9 – Testing and Bug Fixes
- Run unit tests.
- Run integration tests.
- Run security tests.
- Run frontend tests.
- Fix all critical failures.

### Phase 10 – Security Review
- Review authentication and permissions.
- Test prompt injection resistance.
- Review sensitive action handling.
- Review secret management.
- Verify audit integrity.

### Phase 11 – Deployment and Demonstration
- Configure Docker.
- Run the complete application locally.
- Verify all workflows.
- Prepare demonstration scenarios.
- Document setup and usage.

---

## 13. Code Quality Rules

- Write readable, maintainable code.
- Use type hints in Python.
- Use TypeScript instead of untyped JavaScript.
- Follow modular architecture.
- Avoid unnecessary code duplication.
- Keep functions focused on one responsibility.
- Use dependency injection where appropriate.
- Handle exceptions explicitly.
- Add docstrings to important functions.
- Avoid unnecessary abstractions.
- Never silently ignore errors.
- Do not introduce unrelated dependencies.

Before implementing a new feature, inspect the existing codebase and reuse existing components when appropriate.

Do not rewrite working modules without a clear reason.

---

## 14. Definition of Done

A feature is considered complete only when:

1. The implementation follows the project architecture.
2. Input validation is implemented.
3. Authentication and permissions are enforced where required.
4. Error handling is implemented.
5. Relevant automated tests pass.
6. Security requirements are satisfied.
7. Documentation is updated.
8. The feature works with the local development environment.

### Final project acceptance criteria

AEGENTIX is considered ready for its initial release when:

- Users can securely log in.
- Agents can understand and process requests.
- Agents can select and invoke registered tools.
- Unauthorized actions are blocked.
- Sensitive actions trigger approval workflows.
- Approved actions execute exactly once.
- Rejected actions never execute.
- Execution history is traceable.
- Audit logs capture important events.
- The complete application runs locally.
- Automated tests pass.
- No mandatory paid API is required.

---

## 15. Instructions for AI Coding Assistants

When working on AEGENTIX:

1. Read this AGENTS.md before making changes.
2. Inspect the existing project structure.
3. Understand the current implementation before modifying files.
4. Follow the defined technology stack.
5. Implement one development phase at a time.
6. Do not skip security requirements.
7. Do not invent completed features.
8. Do not use placeholder implementations for critical security functionality.
9. Run relevant tests after each implementation.
10. Report files created or modified.
11. Report commands executed and test results.
12. Clearly identify incomplete work and blockers.
13. Never claim that a feature is production-ready without appropriate testing.

### Working principle

Build AEGENTIX as a secure, modular, testable, and maintainable AI agent platform.

**Security first. Controlled autonomy second. Intelligent execution always.**
