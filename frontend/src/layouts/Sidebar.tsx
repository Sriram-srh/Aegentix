import { NavLink } from 'react-router-dom';
import { ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { visibleNavGroups } from './nav';
import { RoleBadge } from '../components/common/StatusBadge';

interface SidebarContentProps {
  onNavigate?: () => void;
  onClose?: () => void;
  showClose?: boolean;
}

function SidebarContent({ onNavigate, onClose, showClose = false }: SidebarContentProps) {
  const { user } = useAuth();
  const groups = visibleNavGroups(user?.role);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-rule px-5 pb-5 pt-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center border-2 border-ink bg-ink font-display text-[17px] font-extrabold leading-none text-paper"
            >
              A
              <span className="absolute -right-[3px] -top-[3px] h-2 w-2 bg-accent" />
            </span>
            <span className="font-display text-[19px] font-extrabold tracking-[0.14em] text-ink">
              AEGENTIX
            </span>
          </div>
          <p className="mt-2 text-[12px] leading-snug text-ink-3">
            Intelligent Agents. Secured Actions.
          </p>
        </div>
        {showClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-sm border border-transparent p-1.5 text-ink-3 transition-colors hover:border-rule hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-5 last:mb-0">
            <p className="eyebrow px-3 pb-1.5">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        [
                          'relative flex items-center gap-2.5 px-3 py-2 font-display text-[14px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                          isActive
                            ? 'bg-paper-3 font-semibold text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent'
                            : 'font-medium text-ink-2 hover:bg-paper-3/60 hover:text-ink',
                        ].join(' ')
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            aria-hidden="true"
                            className={`h-[17px] w-[17px] shrink-0 ${isActive ? 'text-accent' : 'text-ink-3'}`}
                          />
                          <span className="truncate">{item.label}</span>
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

      <div className="border-t border-rule px-5 py-4">
        {user ? (
          <div className="mb-3">
            <p className="eyebrow mb-1">Signed in</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-display text-sm font-semibold text-ink">
                {user.username}
              </span>
              <RoleBadge role={user.role} />
            </div>
          </div>
        ) : null}
        <div className="flex items-start gap-2 border border-rule bg-paper px-3 py-2.5">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="text-[12px] leading-snug text-ink-2">
            The AI proposes. The policy engine authorizes. Sensitive actions wait for a human.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Fixed desktop sidebar. */
export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-rule bg-paper-2 lg:block">
      <SidebarContent />
    </aside>
  );
}

export interface MobileSidebarProps {
  open: boolean;
  onClose: () => void;
}

/** Slide-in navigation drawer for small screens. */
export function MobileSidebar({ open, onClose }: MobileSidebarProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
      <div
        className="absolute inset-0 bg-ink/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className="absolute inset-y-0 left-0 w-72 max-w-[86vw] border-r border-rule-strong bg-paper-2 shadow-lift animate-fade-up"
      >
        <SidebarContent onNavigate={onClose} onClose={onClose} showClose />
      </div>
    </div>
  );
}
