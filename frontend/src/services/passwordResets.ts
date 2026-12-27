import { api } from '../api/client';
import type { Page } from '../types/api';
import type {
  ApprovePasswordResetResponse,
  PasswordResetRequestOut,
  PasswordResetStatus,
} from '../types/passwordReset';

export const passwordResetService = {
  list: (params: { status?: PasswordResetStatus; page?: number; page_size?: number } = {}) =>
    api.get<Page<PasswordResetRequestOut>>('/password-resets', {
      status: params.status,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    }),

  approve: (requestId: number) =>
    api.post<ApprovePasswordResetResponse>(`/password-resets/${requestId}/approve`),

  reject: (requestId: number, note?: string) =>
    api.post<PasswordResetRequestOut>(`/password-resets/${requestId}/reject`, note ? { note } : {}),
};
