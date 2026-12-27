import { NavLink } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { visibleNavGroups } from './nav';
import { BrandLogo } from '../components/common/BrandLogo';
import { RoleBadge } from '../components/common/StatusBadge';

interface SidebarContentProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  onClose?: () => void;
  showClose?: boolean;
}

function SidebarContent({
  collapsed = false,
  onToggleCollapse,
  onNavigate,
  onClose,
  showClose = false,
}: SidebarContentProps) {
  const { user } = useAuth();
  const groups = visibleNavGroups(user?.role);

  return (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-rule/75 ${
          collapsed ? 'px-3 py-5 justify-center' : 'px-5 py-5'
        }`}
      >
        <BrandLogo size="sm" showTagline={!collapsed} collapsed={collapsed} />
        {showClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-xl p-1.5 text-ink-3 transition-colors hover:bg-paper-3/80 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : onToggleCollapse ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-paper-3/80 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:inline-flex"
          >
            {collapsed ? (
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            ) : (
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        ) : null}
      </div>

      {/* Navigation groups */}
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-5 last:mb-0">
            {!collapsed ? <p className="eyebrow px-3 pb-2">{group.label}</p> : null}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        [
                          'group relative flex items-center rounded-xl py-2.5 font-display text-[14px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                          collapsed ? 'justify-center px-2' : 'gap-3 px-3.5',
                          isActive
                            ? 'bg-gradient-to-r from-[#FF853D]/20 to-[#F4510B]/10 font-semibold text-ink shadow-sm ring-1 ring-[#F4510B]/20'
                            : 'font-medium text-ink-2 hover:bg-paper-2/60 hover:text-ink',
                        ].join(' ')
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && !collapsed ? (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-accent"
                            />
                          ) : null}
                          <Icon
                            aria-hidden="true"
                            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                              isActive ? 'text-accent' : 'text-ink-3 group-hover:text-ink'
                            }`}
                          />
                          {!collapsed ? <span className="truncate">{item.label}</span> : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer: User profile + System Healthy */}
      <div className={`border-t border-rule/75 ${collapsed ? 'p-3' : 'p-4'} space-y-3`}>
        {user && !collapsed ? (
          <div className="glass-secondary flex items-center justify-between gap-2 rounded-xl px-3 py-2.5">
            <span className="truncate font-display text-[13px] font-semibold text-ink">
              {user.username}
            </span>
            <RoleBadge role={user.role} />
          </div>
        ) : null}
        <div
          className={`flex items-center rounded-xl border border-ok/25 bg-ok-soft/65 ${
            collapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2.5'
          }`}
          title="System Healthy · All systems operational"
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full bg-ok shadow-[0_0_8px_rgba(22,163,106,0.5)]"
          />
          {!collapsed ? (
            <div className="min-w-0">
              <p className="font-display text-[12px] font-semibold leading-tight text-ink">
                System Healthy
              </p>
              <p className="truncate text-[11px] text-ink-2">All systems operational</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

/** Fixed floating glass desktop sidebar. */
export function Sidebar({ collapsed = false, onToggleCollapse }: SidebarProps) {
  return (
    <aside
      className={`glass-primary fixed bottom-4 left-4 top-4 z-40 hidden rounded-[24px] transition-all duration-200 lg:block ${
        collapsed ? 'w-[76px]' : 'w-64'
      }`}
    >
      <SidebarContent collapsed={collapsed} onToggleCollapse={onToggleCollapse} />
    </aside>
  );
}

export interface MobileSidebarProps {
  open: boolean;
  onClose: () => void;
}

/** Slide-in glass navigation drawer for small screens. */
export function MobileSidebar({ open, onClose }: MobileSidebarProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
      <div
        className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className="glass-floating absolute inset-y-3 left-3 w-72 max-w-[86vw] rounded-[24px] animate-fade-up"
      >
        <SidebarContent onNavigate={onClose} onClose={onClose} showClose />
      </div>
    </div>
  );
}
