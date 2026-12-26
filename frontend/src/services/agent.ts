import { api } from '../api/client';
import type { Page } from '../types/api';
import type { ChatRequest, ChatResponse, SessionOut } from '../types/agent';

export const agentService = {
  chat: (payload: ChatRequest) => api.post<ChatResponse>('/agent/chat', payload),
  listSessions: (page = 1, pageSize = 50) =>
    api.get<Page<SessionOut>>('/agent/sessions', { page, page_size: pageSize }),
  getSession: (sessionId: number) => api.get<SessionOut>(`/agent/sessions/${sessionId}`),
};
