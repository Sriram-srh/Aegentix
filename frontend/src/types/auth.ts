/** Authentication contracts (mirrors backend/app/schemas/auth.py). */

import type { User } from './user';

export interface LoginRequest {
  username: string;
  password: string;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

export interface AuthResponse {
  user: User;
  csrf_token: string;
  expires_in: number;
}

export interface MeResponse {
  user: User;
  csrf_token: string | null;
  auth_method: string | null;
}

export interface LogoutResponse {
  message: string;
}
