import { useLocation } from 'react-router-dom';
import { ChevronRight, LogOut, Menu, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { currentNavItem } from './nav';
import { RoleBadge } from '../components/common/StatusBadge';
import { ThemeSwitch } from '../components/common/ThemeSwitch';
import { NotificationsMenu } from '../components/common/NotificationsMenu';
import { initials } from '../utils/format';
import { Button } from '../components/common/Button';

export interface TopbarProps {
  onOpenNav: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
}

export function Topbar({ onOpenNav, onSignOut, signingOut = false }: TopbarProps) {
  const { user } = useAuth();
  const location = useLocation();
  const navItem = currentNavItem(location.pathname);

  return (
    <header className="sticky top-3 z-30 mx-4 mt-3 sm:mx-6 lg:mx-8">
      <div className="glass-primary flex h-16 items-center justify-between gap-3 rounded-[20px] px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenNav}
            aria-label="Open navigation"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-rule bg-paper-2/70 text-ink transition-colors hover:bg-paper-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden"
          >
            <Menu aria-hidden="true" className="h-4 w-4" />
          </button>

          {/* Workspace / Console pill */}
          <div className="hidden items-center gap-2 rounded-xl border border-rule/80 bg-paper-2/60 px-3 py-1.5 sm:inline-flex">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            <div className="leading-tight">
              <p className="font-display text-[12px] font-semibold text-ink">Console</p>
              <p className="text-[10.5px] text-ink-3">Production</p>
            </div>
          </div>

          <ChevronRight aria-hidden="true" className="hidden h-4 w-4 text-ink-3 sm:block" />

          {/* Current Page Breadcrumb */}
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-ink sm:text-[15px]">
              {navItem?.label ?? 'AEGENTIX'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeSwitch />

          <NotificationsMenu />

          {user ? (
            <div className="flex items-center gap-2.5 rounded-full border border-rule/80 bg-paper-2/65 py-1 pl-1.5 pr-3">
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#17191F] font-display text-[11px] font-bold text-white"
              >
                {initials(user.username)}
              </span>
              <div className="hidden min-w-0 md:block">
                <p className="truncate font-display text-[12.5px] font-semibold leading-tight text-ink">
                  {user.username}
                </p>
              </div>
              <div className="hidden sm:block">
                <RoleBadge role={user.role} />
              </div>
            </div>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            onClick={onSignOut}
            loading={signingOut}
            icon={<LogOut aria-hidden="true" className="h-3.5 w-3.5" />}
            aria-label="Sign out"
          >
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
