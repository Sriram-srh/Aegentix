import { api } from '../api/client';
import type { Page } from '../types/api';
import type { ApprovalDecisionResponse, ApprovalOut } from '../types/approval';

export const approvalService = {
  listPending: (page = 1, pageSize = 50) =>
    api.get<Page<ApprovalOut>>('/approvals/pending', { page, page_size: pageSize }),
  get: (approvalId: number) => api.get<ApprovalOut>(`/approvals/${approvalId}`),
  approve: (approvalId: number) =>
    api.post<ApprovalDecisionResponse>(`/approvals/${approvalId}/approve`),
  reject: (approvalId: number) =>
    api.post<ApprovalDecisionResponse>(`/approvals/${approvalId}/reject`),
};
