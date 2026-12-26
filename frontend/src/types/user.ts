/** User, role and user-administration contracts (mirrors backend/app/schemas/user.py). */

export type Role = 'ADMIN' | 'OPERATOR' | 'VIEWER';

export interface User {
  id: number;
  username: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserUpdateRequest {
  role?: Role;
  is_active?: boolean;
}

export interface UserListParams {
  page?: number;
  page_size?: number;
  query?: string;
  role?: Role | '';
  is_active?: boolean | '';
}
