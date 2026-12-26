import { api } from '../api/client';
import type { Page } from '../types/api';
import type { Role, User, UserListParams, UserUpdateRequest } from '../types/user';

export const userService = {
  list: (params: UserListParams = {}) =>
    api.get<Page<User>>('/users', {
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
      query: params.query,
      role: params.role,
      is_active: params.is_active,
    }),
  update: (userId: number, payload: UserUpdateRequest) =>
    api.patch<User>(`/users/${userId}`, payload),
};

export type { Role };
