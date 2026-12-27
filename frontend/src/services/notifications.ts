import { api } from '../api/client';
import type { NotificationListResponse, NotificationOut } from '../types/passwordReset';

export const notificationService = {
  list: (limit = 30) => api.get<NotificationListResponse>('/notifications', { limit }),

  markRead: (notificationId: number) =>
    api.post<NotificationOut>(`/notifications/${notificationId}/read`),

  markAllRead: () => api.post<{ updated: number }>('/notifications/read-all'),
};
