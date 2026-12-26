import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, currentNavItem, visibleNavGroups } from './nav';

function labelsFor(role: 'ADMIN' | 'OPERATOR' | 'VIEWER' | null): string[] {
  return visibleNavGroups(role).flatMap((group) => group.items.map((item) => item.label));
}

describe('role-aware navigation', () => {
  it('shows every section to ADMIN', () => {
    expect(labelsFor('ADMIN')).toEqual([
      'Dashboard',
      'Agent Chat',
      'Executions',
      'Approvals',
      'Tools',
      'Audit Logs',
      'Users',
      'Settings',
    ]);
  });

  it('hides admin-only sections from OPERATOR', () => {
    expect(labelsFor('OPERATOR')).toEqual([
      'Dashboard',
      'Agent Chat',
      'Executions',
      'Approvals',
      'Tools',
      'Settings',
    ]);
  });

  it('hides reviewer and admin sections from VIEWER and unknown roles', () => {
    expect(labelsFor('VIEWER')).toEqual([
      'Dashboard',
      'Agent Chat',
      'Executions',
      'Tools',
      'Settings',
    ]);
    expect(labelsFor(null)).toEqual(['Dashboard', 'Agent Chat', 'Executions', 'Tools', 'Settings']);
  });

  it('keeps the navigation metadata immutable between calls', () => {
    const before = NAV_GROUPS.flatMap((group) => group.items).length;
    visibleNavGroups('VIEWER');
    expect(NAV_GROUPS.flatMap((group) => group.items).length).toBe(before);
  });

  it('resolves the current section for simple and nested paths', () => {
    expect(currentNavItem('/')?.label).toBe('Dashboard');
    expect(currentNavItem('/agent')?.label).toBe('Agent Chat');
    expect(currentNavItem('/executions')?.label).toBe('Executions');
    expect(currentNavItem('/executions/42')?.label).toBe('Executions');
    expect(currentNavItem('/tools/9')?.label).toBe('Tools');
    expect(currentNavItem('/unknown')).toBeNull();
  });
});
