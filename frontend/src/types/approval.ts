/** Human-in-the-loop approval contracts (mirrors backend/app/schemas/approval.py). */

import type { ExecutionStatus } from './execution';

export type ApprovalStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'EXECUTED'
  | 'FAILED';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ApprovalOut {
  id: number;
  execution_id: number;
  requested_by: number;
  requested_by_username: string | null;
  action_type: string;
  action_payload: Record<string, unknown>;
  payload_hash: string;
  risk_level: RiskLevel;
  reason: string | null;
  target_resource: string | null;
  status: ApprovalStatus;
  reviewed_by: number | null;
  reviewed_by_username: string | null;
  reviewed_at: string | null;
  expires_at: string;
  executed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalDecisionResponse {
  approval: ApprovalOut;
  execution_id: number;
  execution_status: ExecutionStatus;
  response: string | null;
}
