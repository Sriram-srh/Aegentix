import { useLocation } from 'react-router-dom';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { currentNavItem } from './nav';
import { RoleBadge } from '../components/common/StatusBadge';
import { initials } from '../utils/format';
import { Button } from '../components/common/Button';

export interface TopbarProps {
  onOpenNav: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
}

export function Topbar({ onOpenNav, onSignOut, signingOut = false }: TopbarProps) {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navItem = currentNavItem(location.pathname);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-rule bg-paper/95 px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          className="inline-flex h-9 w-9 items-center justify-center border border-rule-strong bg-paper-2 text-ink transition-colors hover:bg-paper-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden"
        >
          <Menu aria-hidden="true" className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <p className="eyebrow leading-none">Console</p>
          <p className="truncate font-display text-sm font-semibold leading-tight text-ink">
            {navItem?.label ?? 'AEGENTIX'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5">
        {user ? (
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 items-center justify-center border border-rule-strong bg-paper-3 font-display text-[12px] font-bold text-ink"
            >
              {initials(user.username)}
            </span>
            <div className="hidden min-w-0 sm:block">
              <p className="truncate font-display text-[13px] font-semibold leading-tight text-ink">
                {user.username}
              </p>
              <div className="mt-0.5">
                <RoleBadge role={user.role} />
              </div>
            </div>
          </div>
        ) : null}

        <span aria-hidden="true" className="mx-0.5 hidden h-6 w-px bg-rule sm:block" />

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex h-9 w-9 items-center justify-center border border-rule-strong bg-paper-2 text-ink-2 transition-colors hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {theme === 'dark' ? (
            <Sun aria-hidden="true" className="h-4 w-4" />
          ) : (
            <Moon aria-hidden="true" className="h-4 w-4" />
          )}
        </button>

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
    </header>
  );
}
