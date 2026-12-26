/** Agent execution and session contracts (mirrors backend/app/schemas/agent.py). */

import type { ApprovalOut, RiskLevel } from './approval';
import type { PaginationParams } from './api';

export type ExecutionStatus =
  | 'RUNNING'
  | 'PENDING_APPROVAL'
  | 'COMPLETED'
  | 'FAILED'
  | 'BLOCKED'
  | 'REJECTED'
  | 'EXPIRED';

export type ToolExecutionStatus =
  | 'AWAITING_APPROVAL'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'FAILED'
  | 'DENIED'
  | 'EXPIRED';

export interface SessionOut {
  id: number;
  session_name: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ToolExecutionOut {
  id: number;
  execution_id: number;
  approval_id: number | null;
  tool_name: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown> | null;
  status: ToolExecutionStatus;
  risk_level: RiskLevel;
  requires_approval: boolean;
  error_code: string | null;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface ExecutionSummary {
  id: number;
  session_id: number;
  request: string;
  execution_status: ExecutionStatus;
  error_code: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface ExecutionDetail extends ExecutionSummary {
  response: string | null;
  tool_executions: ToolExecutionOut[];
  approvals: ApprovalOut[];
}

export interface ChatRequest {
  message: string;
  session_id?: number | null;
}

export interface ChatResponse {
  execution_id: number;
  session_id: number;
  status: ExecutionStatus;
  response: string | null;
  error_code: string | null;
  approval: ApprovalOut | null;
}

export interface ExecutionListParams extends PaginationParams {
  status?: ExecutionStatus | '';
  session_id?: number;
}
