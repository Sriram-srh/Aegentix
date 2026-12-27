import { api } from '../api/client';
import type {
  AuthResponse,
  LoginRequest,
  LogoutResponse,
  MeResponse,
  RegisterRequest,
} from '../types/auth';
import type { User } from '../types/user';

export const authService = {
  login: (payload: LoginRequest) => api.post<AuthResponse>('/auth/login', payload),
  register: (payload: RegisterRequest) => api.post<User>('/auth/register', payload),
  me: () => api.get<MeResponse>('/auth/me'),
  logout: () => api.post<LogoutResponse>('/auth/logout'),
  changePassword: (payload: { current_password: string; new_password: string }) =>
    api.post<{ message: string }>('/auth/change-password', payload),
  forgotPassword: (payload: { identifier: string; reason?: string }) =>
    api.post<{ message: string }>('/auth/forgot-password', payload),
  resetPassword: (payload: { token: string; new_password: string }) =>
    api.post<{ message: string }>('/auth/reset-password', payload),
};
