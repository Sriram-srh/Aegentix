"""Canonical audit event names (stable strings for logs and tests)."""

from __future__ import annotations

from enum import StrEnum


class AuditEvent(StrEnum):
    USER_REGISTERED = "user_registered"
    USER_LOGIN_SUCCEEDED = "user_login_succeeded"
    USER_LOGIN_FAILED = "user_login_failed"
    USER_LOGOUT = "user_logout"
    USER_ROLE_CHANGED = "user_role_changed"
    USER_STATUS_CHANGED = "user_status_changed"
    PASSWORD_CHANGED = "password_changed"
    PASSWORD_CHANGE_FAILED = "password_change_failed"
    PASSWORD_RESET_REQUESTED = "password_reset_requested"
    PASSWORD_RESET_APPROVED = "password_reset_approved"
    PASSWORD_RESET_REJECTED = "password_reset_rejected"
    PASSWORD_RESET_COMPLETED = "password_reset_completed"
    PASSWORD_RESET_FAILED = "password_reset_failed"
    CSRF_VALIDATION_FAILED = "csrf_validation_failed"

    AGENT_EXECUTION_STARTED = "agent_execution_started"
    AGENT_EXECUTION_COMPLETED = "agent_execution_completed"
    AGENT_EXECUTION_BLOCKED = "agent_execution_blocked"
    AGENT_EXECUTION_FAILED = "agent_execution_failed"
    AGENT_EXECUTION_REJECTED = "agent_execution_rejected"
    AGENT_EXECUTION_EXPIRED = "agent_execution_expired"

    INPUT_GUARDRAIL_BLOCKED = "input_guardrail_blocked"
    POLICY_DECISION = "policy_decision"
    PERMISSION_DENIED = "permission_denied"

    TOOL_INVOKED = "tool_invoked"
    TOOL_EXECUTED = "tool_executed"
    TOOL_EXECUTION_FAILED = "tool_execution_failed"
    TOOL_ENABLED = "tool_enabled"
    TOOL_DISABLED = "tool_disabled"
    SENSITIVE_OPERATION_EXECUTED = "sensitive_operation_executed"

    APPROVAL_REQUESTED = "approval_requested"
    APPROVAL_APPROVED = "approval_approved"
    APPROVAL_REJECTED = "approval_rejected"
    APPROVAL_EXPIRED = "approval_expired"
    APPROVAL_EXECUTION_FAILED = "approval_execution_failed"
    APPROVAL_PAYLOAD_MISMATCH = "approval_payload_mismatch"
    APPROVAL_DECISION_INVALID = "approval_decision_invalid"
