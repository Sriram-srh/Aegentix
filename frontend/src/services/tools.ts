import { api } from '../api/client';
import type { Page } from '../types/api';
import type { ToolOut, ToolUpdateRequest } from '../types/tool';

export const toolService = {
  list: (page = 1, pageSize = 100) =>
    api.get<Page<ToolOut>>('/tools', { page, page_size: pageSize }),
  get: (toolId: number) => api.get<ToolOut>(`/tools/${toolId}`),
  update: (toolId: number, payload: ToolUpdateRequest) =>
    api.patch<ToolOut>(`/tools/${toolId}`, payload),
};
