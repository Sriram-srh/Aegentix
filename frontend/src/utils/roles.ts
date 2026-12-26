/**
 * Presentation-only role helpers.
 *
 * These helpers decide which navigation and controls to show. They are NOT a
 * security boundary: every protected operation is authorized by the backend.
 */

import type { Role } from '../types/user';

export const ALL_ROLES: Role[] = ['VIEWER', 'OPERATOR', 'ADMIN'];

export function isReviewerRole(role: Role | null | undefined): boolean {
  return role === 'ADMIN' || role === 'OPERATOR';
}

export function canManageTools(role: Role | null | undefined): boolean {
  return role === 'ADMIN';
}

export function canManageUsers(role: Role | null | undefined): boolean {
  return role === 'ADMIN';
}

export function canReadAudit(role: Role | null | undefined): boolean {
  return role === 'ADMIN';
}

export function canChat(role: Role | null | undefined): boolean {
  return role === 'VIEWER' || role === 'OPERATOR' || role === 'ADMIN';
}
