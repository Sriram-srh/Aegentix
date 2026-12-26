import { api } from '../api/client';
import type { HealthResponse } from '../types/api';
import type { PublicSettings } from '../types/settings';

export const settingsService = {
  get: () => api.get<PublicSettings>('/settings'),
  health: () => api.get<HealthResponse>('/health'),
};
