import { api } from '../api/client';
import type { Page } from '../types/api';
import type { ExecutionDetail, ExecutionListParams, ExecutionSummary } from '../types/execution';

export const executionService = {
  list: (params: ExecutionListParams = {}) =>
    api.get<Page<ExecutionSummary>>('/agent/executions', {
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
      status: params.status,
      session_id: params.session_id,
    }),
  get: (executionId: number) => api.get<ExecutionDetail>(`/agent/executions/${executionId}`),
};
