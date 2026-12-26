/** Display labels and tones for backend enums. Presentation only — never authorization. */

import type { ApprovalStatus } from '../types/approval';
import type { AuditOutcome } from '../types/audit';
import type { ExecutionStatus, ToolExecutionStatus } from '../types/execution';
import type { ToolCategory } from '../types/tool';
import type { Role } from '../types/user';

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'critical' | 'info';

export const RISK_LABELS: Record<string, string> = {
  LOW: 'Low risk',
  MEDIUM: 'Medium risk',
  HIGH: 'High risk',
  CRITICAL: 'Critical risk',
};

export const SHORT_RISK_LABELS: Record<string, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

export function riskLabel(risk: string): string {
  return SHORT_RISK_LABELS[risk] ?? risk;
}

export function riskTone(risk: string): BadgeTone {
  switch (risk) {
    case 'LOW':
      return 'ok';
    case 'MEDIUM':
      return 'warn';
    case 'HIGH':
      return 'danger';
    case 'CRITICAL':
      return 'critical';
    default:
      return 'neutral';
  }
}

export const EXECUTION_STATUS_LABELS: Record<ExecutionStatus, string> = {
  RUNNING: 'Running',
  PENDING_APPROVAL: 'Awaiting approval',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  BLOCKED: 'Blocked',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
};

export const EXECUTION_STATUSES: ExecutionStatus[] = [
  'RUNNING',
  'PENDING_APPROVAL',
  'COMPLETED',
  'FAILED',
  'BLOCKED',
  'REJECTED',
  'EXPIRED',
];

export function executionStatusLabel(status: string): string {
  return EXECUTION_STATUS_LABELS[status as ExecutionStatus] ?? status;
}

export function executionStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'COMPLETED':
      return 'ok';
    case 'PENDING_APPROVAL':
      return 'accent';
    case 'RUNNING':
      return 'info';
    case 'FAILED':
    case 'BLOCKED':
      return 'danger';
    case 'REJECTED':
      return 'critical';
    case 'EXPIRED':
      return 'warn';
    default:
      return 'neutral';
  }
}

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: 'Pending review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  EXECUTED: 'Executed',
  FAILED: 'Execution failed',
};

export function approvalStatusLabel(status: string): string {
  return APPROVAL_STATUS_LABELS[status as ApprovalStatus] ?? status;
}

export function approvalStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'PENDING':
      return 'accent';
    case 'APPROVED':
      return 'info';
    case 'EXECUTED':
      return 'ok';
    case 'REJECTED':
      return 'danger';
    case 'FAILED':
      return 'danger';
    case 'EXPIRED':
      return 'warn';
    default:
      return 'neutral';
  }
}

export const TOOL_STATUS_LABELS: Record<ToolExecutionStatus, string> = {
  AWAITING_APPROVAL: 'Awaiting approval',
  EXECUTING: 'Executing',
  EXECUTED: 'Executed',
  FAILED: 'Failed',
  DENIED: 'Denied',
  EXPIRED: 'Expired',
};

export function toolStatusLabel(status: string): string {
  return TOOL_STATUS_LABELS[status as ToolExecutionStatus] ?? status;
}

export function toolStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'EXECUTED':
      return 'ok';
    case 'AWAITING_APPROVAL':
      return 'accent';
    case 'EXECUTING':
      return 'info';
    case 'FAILED':
      return 'danger';
    case 'DENIED':
      return 'critical';
    case 'EXPIRED':
      return 'warn';
    default:
      return 'neutral';
  }
}

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  READ: 'Read',
  CREATE: 'Create',
  UPDATE: 'Update',
  DELETE: 'Delete',
};

export function toolCategoryLabel(category: string): string {
  return TOOL_CATEGORY_LABELS[category as ToolCategory] ?? category;
}

export function outcomeTone(outcome: AuditOutcome | string): BadgeTone {
  switch (outcome) {
    case 'SUCCESS':
      return 'ok';
    case 'FAILURE':
      return 'danger';
    case 'DENIED':
      return 'critical';
    case 'INFO':
      return 'info';
    default:
      return 'neutral';
  }
}

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Administrator',
  OPERATOR: 'Operator',
  VIEWER: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: 'Manages users, tools and audit logs; reviews approvals.',
  OPERATOR: 'Creates and updates records; reviews others’ approvals.',
  VIEWER: 'Read-only access to own records, knowledge and chat.',
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}

export interface AuditEventOption {
  value: string;
  label: string;
}

export const AUDIT_EVENT_TYPES: AuditEventOption[] = [
  { value: 'user_registered', label: 'User registered' },
  { value: 'user_login_succeeded', label: 'Login succeeded' },
  { value: 'user_login_failed', label: 'Login failed' },
  { value: 'user_logout', label: 'Logout' },
  { value: 'user_role_changed', label: 'Role changed' },
  { value: 'user_status_changed', label: 'User status changed' },
  { value: 'csrf_validation_failed', label: 'CSRF validation failed' },
  { value: 'agent_execution_started', label: 'Execution started' },
  { value: 'agent_execution_completed', label: 'Execution completed' },
  { value: 'agent_execution_blocked', label: 'Execution blocked' },
  { value: 'agent_execution_failed', label: 'Execution failed' },
  { value: 'agent_execution_rejected', label: 'Execution rejected' },
  { value: 'agent_execution_expired', label: 'Execution expired' },
  { value: 'input_guardrail_blocked', label: 'Input guardrail blocked' },
  { value: 'policy_decision', label: 'Policy decision' },
  { value: 'permission_denied', label: 'Permission denied' },
  { value: 'tool_invoked', label: 'Tool invoked' },
  { value: 'tool_executed', label: 'Tool executed' },
  { value: 'tool_execution_failed', label: 'Tool execution failed' },
  { value: 'tool_enabled', label: 'Tool enabled' },
  { value: 'tool_disabled', label: 'Tool disabled' },
  { value: 'sensitive_operation_executed', label: 'Sensitive operation executed' },
  { value: 'approval_requested', label: 'Approval requested' },
  { value: 'approval_approved', label: 'Approval approved' },
  { value: 'approval_rejected', label: 'Approval rejected' },
  { value: 'approval_expired', label: 'Approval expired' },
  { value: 'approval_execution_failed', label: 'Approval execution failed' },
  { value: 'approval_payload_mismatch', label: 'Approval payload mismatch' },
  { value: 'approval_decision_invalid', label: 'Approval decision invalid' },
];

export function auditEventLabel(eventType: string): string {
  return AUDIT_EVENT_TYPES.find((item) => item.value === eventType)?.label ?? eventType;
}

export const AUDIT_OUTCOMES: AuditOutcome[] = ['SUCCESS', 'FAILURE', 'DENIED', 'INFO'];
