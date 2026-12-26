import {
  History,
  LayoutDashboard,
  MessageSquare,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '../types/user';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Presentation-only visibility filter. Backend authorization is authoritative. */
  roles?: Role[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/agent', label: 'Agent Chat', icon: MessageSquare },
      { to: '/executions', label: 'Executions', icon: History },
    ],
  },
  {
    label: 'Governance',
    items: [
      { to: '/approvals', label: 'Approvals', icon: ShieldCheck, roles: ['ADMIN', 'OPERATOR'] },
      { to: '/tools', label: 'Tools', icon: Wrench },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText, roles: ['ADMIN'] },
      { to: '/users', label: 'Users', icon: Users, roles: ['ADMIN'] },
    ],
  },
  {
    label: 'System',
    items: [{ to: '/settings', label: 'Settings', icon: Settings }],
  },
];

export function visibleNavGroups(role: Role | null | undefined): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !item.roles || (role !== null && role !== undefined && item.roles.includes(role)),
    ),
  })).filter((group) => group.items.length > 0);
}

function matchesPath(item: NavItem, pathname: string): boolean {
  if (item.end) return pathname === item.to;
  if (item.to === '/executions')
    return pathname === '/executions' || pathname.startsWith('/executions/');
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/** Find the nav item that matches the current path, for the topbar section label. */
export function currentNavItem(pathname: string): NavItem | null {
  const items = NAV_GROUPS.flatMap((group) => group.items);
  return items.find((item) => matchesPath(item, pathname)) ?? null;
}
