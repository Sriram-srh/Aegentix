/** Audit log contracts (mirrors backend/app/schemas/audit.py). */

import type { PaginationParams } from './api';

export type AuditOutcome = 'SUCCESS' | 'FAILURE' | 'DENIED' | 'INFO';

export interface AuditLogOut {
  id: number;
  execution_id: number | null;
  user_id: number | null;
  event_type: string;
  outcome: string;
  resource_type: string | null;
  resource_id: string | null;
  event_details: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogParams extends PaginationParams {
  execution_id?: number;
  event_type?: string;
  user_id?: number;
  outcome?: AuditOutcome | '';
}
