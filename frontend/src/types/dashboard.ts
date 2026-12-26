/** Dashboard summary contract (mirrors backend/app/schemas/dashboard.py). */

import type { ApprovalOut } from './approval';
import type { ExecutionSummary } from './execution';
import type { Role } from './user';

export interface DashboardSummary {
  role: Role;
  my_executions_total: number;
  my_executions_completed: number;
  my_executions_pending_approval: number;
  my_executions_blocked_or_failed: number;
  my_executions_rejected: number;
  my_executions_expired: number;
  my_records_count: number;
  pending_approvals_for_me: number;
  knowledge_articles_count: number;
  tools_enabled: number;
  tools_total: number;
  recent_executions: ExecutionSummary[];
  recent_pending_approvals: ApprovalOut[];
  can_review_approvals: boolean;
  can_manage_tools: boolean;
  can_manage_users: boolean;
  can_read_audit: boolean;
}
