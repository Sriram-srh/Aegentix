import { api } from '../api/client';
import type { Page } from '../types/api';
import type { AuditLogOut, AuditLogParams } from '../types/audit';

export const auditService = {
  list: (params: AuditLogParams = {}) =>
    api.get<Page<AuditLogOut>>('/audit-logs', {
      page: params.page ?? 1,
      page_size: params.page_size ?? 25,
      execution_id: params.execution_id,
      event_type: params.event_type,
      user_id: params.user_id,
      outcome: params.outcome,
    }),
  listForExecution: (executionId: number, page = 1, pageSize = 100) =>
    api.get<Page<AuditLogOut>>(`/audit-logs/${executionId}`, { page, page_size: pageSize }),
};
