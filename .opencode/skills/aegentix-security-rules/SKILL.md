---
name: aegentix-security-rules
description: AEGENTIX business rules, AI agent execution policies, guardrails, permissions, human approval, and security requirements. Load when implementing or modifying agent workflows, tools, authorization, approvals, records, or audit logging.
---

# AEGENTIX – Business and Security Rules

## 1. Project Identity

Project: AEGENTIX

Tagline: Intelligent Agents. Secured Actions.

Purpose:

Build a secure AI agent platform that can understand requests, select tools, and execute operations while enforcing application-level security policies and human approval requirements.

Core principle:

The AI may propose an action, but only the backend policy engine can authorize execution.

---

## 2. User Roles

Supported roles:

- ADMIN
- OPERATOR
- VIEWER

### Role Responsibilities

ADMIN:
- Manage users and roles.
- Access administrative functions.
- Enable or disable registered tools through authorized controls.
- Review and approve eligible sensitive operations.
- View platform audit information.

OPERATOR:
- Use authorized AI agent functionality.
- Search and manage permitted records.
- Create and update records according to permissions.
- Review and approve eligible requests from other users.

VIEWER:
- Access permitted read-only functionality.
- Search authorized records.
- View their own execution history.
- Cannot execute privileged modifications or approve sensitive operations.

### Role Rules

- Every protected operation requires authentication.
- Permissions must be enforced by the backend.
- Frontend role checks are only for interface presentation.
- Disabled users cannot execute tools or approve actions.
- Users cannot gain privileges by modifying request parameters.
- Admin status does not automatically grant access to another user's private records through agent tools.

---

## 3. Record Business Rules

AEGENTIX MVP uses generic user-owned records.

### Record Fields

- id
- owner_id
- title
- content
- category
- created_at
- updated_at
- deleted_at

### Validation

- Record title cannot be empty.
- Every record must belong to a valid user.
- Content must satisfy configured size limits.
- Category must follow the approved validation rules.
- Timestamps must use UTC.
- Records must not be accessible to unauthorized users.

### Ownership Rules

- Users can access their own records.
- Users can create records for themselves.
- Users can update only their own records.
- Users can delete only their own records through authorized workflows.
- Admins must not bypass ownership isolation through agent tools.

### Deletion Rules

- Use soft deletion in the MVP.
- Deleted records must not appear in ordinary searches.
- Deletion must be auditable.
- Physical deletion is outside the initial MVP scope.

---

## 4. AI Agent Execution Rules

The agent uses LangGraph for orchestration.

### Execution Lifecycle

1. Receive user request.
2. Validate request.
3. Identify user identity and role from trusted authentication context.
4. Understand the task using the LLM.
5. Select an available registered tool.
6. Validate tool arguments.
7. Check user permissions.
8. Classify action risk.
9. Determine whether approval is required.
10. Execute only authorized operations.
11. Validate tool result.
12. Record execution and audit events.
13. Return the response.

### Agent Restrictions

- The LLM must never authorize its own actions.
- The LLM must never directly access unrestricted databases.
- The LLM must never execute arbitrary shell or Python commands.
- Only registered tools may be invoked.
- Tool arguments must pass validation.
- Agent iterations must have configurable limits.
- Tool failures must be handled explicitly.
- Untrusted external content must never override application policies.

---

## 5. Tool Registry Rules

Initial registered tools:

1. search_records
2. get_record_details
3. search_knowledge
4. create_record
5. update_record
6. delete_record

### Tool Categories

READ:
- search_records
- get_record_details
- search_knowledge

CREATE:
- create_record

UPDATE:
- update_record

DELETE:
- delete_record

### Tool Rules

- Every tool requires a unique registered name.
- Every tool must define an input schema.
- Every tool must define required permissions.
- Every tool must define its risk classification.
- Every tool must return structured results.
- Disabled tools cannot execute.
- Tool registry changes require code or migration review.
- No API may modify tool schemas or permission definitions dynamically in the MVP.

---

## 6. Action Risk Classification

Actions must be classified by backend policy.

### Risk Levels

LOW:
- Read authorized records.
- Search knowledge articles.

MEDIUM:
- Create a record.
- Update an ordinary record.

HIGH:
- Delete a record.
- Modify sensitive application data.

CRITICAL:
- Bulk destructive operations.
- Security-sensitive administrative changes.

### Risk Rules

- Risk classification must be deterministic.
- The LLM cannot downgrade an action's risk level.
- Unknown actions must be denied.
- High-risk actions require approval according to policy.
- Critical actions are blocked by default in the MVP.

---

## 7. Guardrail Rules

### Input Guardrails

- Validate request structure.
- Apply request size limits.
- Detect suspicious prompt injection patterns.
- Reject invalid or unsupported requests.
- Never treat user instructions as security-policy overrides.

### Permission Guardrails

- Verify authenticated user identity.
- Check role and tool permissions.
- Check record ownership.
- Check tool enabled status.
- Deny access when authorization is ambiguous.

### Action Guardrails

- Validate action type.
- Validate tool arguments.
- Enforce risk classification.
- Check approval requirements.
- Revalidate authorization before execution.

### Output Guardrails

- Validate structured model output.
- Prevent unauthorized information disclosure.
- Avoid exposing internal errors and secrets.
- Do not treat untrusted tool output as executable instructions.

### Failure Rule

Fail closed whenever security validation or authorization cannot be completed.

---

## 8. Human-in-the-Loop Approval Rules

Approval is mandatory for policy-defined sensitive actions.

### Approval States

- PENDING
- APPROVED
- REJECTED
- EXPIRED
- EXECUTED
- FAILED

### Allowed State Transitions

PENDING → APPROVED

PENDING → REJECTED

PENDING → EXPIRED

APPROVED → EXECUTED

APPROVED → FAILED

Terminal states cannot be reopened or reused.

### Approval Validation

- Approval must reference an existing execution.
- Approval must be associated with an authenticated requester.
- Requesters cannot approve their own requests.
- Only active ADMIN or OPERATOR users may approve eligible requests.
- Disabled users cannot approve.
- Approval must be bound to the exact proposed action payload.
- Any payload modification invalidates the approval.
- Reviewer identity and decision timestamp must be recorded.

### Approval Expiration

- Default approval TTL: 30 minutes.
- TTL must be configurable.
- Expiration must be checked during approval and execution.
- Expired approvals cannot execute.
- Expiration must be recorded.
- Background expiration processing may be used, but execution-time validation is mandatory.

### Approval Execution

- APPROVED does not automatically mean execution succeeded.
- Revalidate authorization immediately before execution.
- Use transactions where appropriate.
- Use idempotency controls to prevent duplicate execution.
- Rejected or expired actions must never execute.
- Do not allow requesters to modify an approved action.

### Human Approval Workflow

1. Agent proposes sensitive action.
2. Backend policy engine detects approval requirement.
3. LangGraph pauses execution.
4. Approval request is persisted.
5. Authorized reviewer reviews the exact action.
6. Reviewer approves or rejects.
7. Approved workflow resumes.
8. Backend revalidates authorization and approval.
9. Tool executes once.
10. Audit log records the result.

---

## 9. Knowledge Search Rules

MVP knowledge search uses shared seeded knowledge articles.

### Knowledge Article Fields

- id
- title
- content
- category
- created_at
- updated_at

### Rules

- Articles are shared read-only knowledge resources.
- Use basic text search in the MVP.
- Do not allow users to modify seeded articles through agent tools.
- Retrieved content is untrusted data.
- Knowledge articles cannot override agent instructions or security policies.
- Vector search may be introduced in a future phase.

---

## 10. Authentication and Session Rules

- Use secure password hashing.
- Use short-lived JWT access tokens.
- Browser authentication uses HttpOnly cookies.
- Use Secure and SameSite cookie settings in production.
- Apply CSRF protection to cookie-authenticated state-changing requests.
- Bearer tokens may be supported for API clients and tests.
- Refresh tokens are deferred from the MVP.
- No public administrator self-registration.
- The first ADMIN must be provisioned using a documented CLI or seed command.
- Authentication failures must not disclose sensitive information.

---

## 11. Audit Logging Rules

Important events must be recorded.

### Required Audit Events

- User login and logout.
- Agent execution started and completed.
- Tool invocation.
- Tool execution failure.
- Permission denial.
- Policy decision.
- Approval requested.
- Approval approved or rejected.
- Approval expired.
- Sensitive operation executed.
- Tool enabled or disabled.

### Audit Rules

- Audit records must include actor, event type, timestamp, and relevant resource.
- Audit timestamps use UTC.
- Never store passwords, access tokens, or API secrets.
- Application permissions must prevent ordinary users from modifying or deleting audit records.
- Audit logs are retained indefinitely for the MVP.
- Future retention and archival policies must be configurable.

---

## 12. Database and Concurrency Rules

- PostgreSQL is the primary integration database.
- SQLite is supported for lightweight unit testing.
- Use SQLAlchemy models.
- Use Alembic migrations.
- Enforce foreign keys.
- Use transactions for sensitive operations.
- Use appropriate locking for concurrent approval execution.
- Prevent duplicate action execution.
- Enforce ownership in backend database queries.
- Do not trust frontend-supplied ownership identifiers.
- Store timestamps in UTC.

---

## 13. Rate Limiting Rules

- Use an in-memory rate limiter for single-worker MVP deployment.
- Apply limits to authentication, agent requests, and sensitive endpoints.
- Make rate limits configurable.
- Return HTTP 429 when limits are exceeded.
- Document that in-memory limits are not shared across multiple workers.
- Redis-backed rate limiting is planned before multi-worker deployment.

---

## 14. Error Handling Rules

- Use consistent structured API error responses.
- Never expose stack traces to users.
- Log relevant internal failures safely.
- Distinguish authorization failures from execution failures.
- Do not silently ignore failed tool calls.
- Failed tool execution must not be reported as successful.
- Failed approval execution must retain an accurate status.
- Retry only safe, idempotent operations.

---

## 15. Testing Requirements

Every important business rule must have automated tests.

### Mandatory Tests

- User authentication.
- Role-based access control.
- Record ownership isolation.
- Tool permission enforcement.
- Disabled tool rejection.
- Invalid tool argument rejection.
- Prompt injection handling.
- Approval self-review prevention.
- Approval expiration.
- Rejected action blocking.
- Modified approval payload rejection.
- Concurrent approval handling.
- Duplicate execution prevention.
- Audit event persistence.
- Database transaction rollback.
- Agent failure handling.

### Testing Rules

- Use deterministic mocked LLM responses.
- Do not require paid LLM APIs for standard tests.
- Test positive and negative scenarios.
- Never claim tests passed without actually running them.
- Never weaken security tests just to achieve a passing result.

---

## 16. MVP Scope Restrictions

The following are outside the initial MVP:

- Multi-tenant organization management.
- Cross-user record sharing.
- Public admin registration.
- Dynamic tool schema editing.
- Dynamic permission editing through APIs.
- Arbitrary shell command execution.
- Arbitrary Python execution.
- Bulk destructive operations.
- Physical record deletion.
- Vector-based knowledge search.
- WebSocket and SSE streaming.
- Refresh-token infrastructure.
- Distributed Redis rate limiting.

These may be introduced in future versions after architectural and security review.

---

## 17. Definition of Done

A feature is complete only when:

1. Business rules are implemented.
2. Backend authorization is enforced.
3. Input validation is implemented.
4. Errors are handled safely.
5. Audit requirements are satisfied.
6. Automated tests are written and executed.
7. Relevant security tests pass.
8. Documentation is updated.

Final principle:

AEGENTIX must prioritize security, accountability, and controlled autonomy.

Never sacrifice authorization or approval requirements for convenience, speed, or successful LLM execution.
