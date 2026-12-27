import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { Sidebar, MobileSidebar } from './Sidebar';
import { Topbar } from './Topbar';

/** Authenticated application shell: floating glass sidebar, topbar and routed content. */
export function AppLayout() {
  const { logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Close on Escape and lock background scroll while the drawer is open.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  const onSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }, [logout, navigate]);

  return (
    <div className="app-canvas min-h-screen text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-xl focus:border focus:border-accent focus:bg-paper-2 focus:px-3.5 focus:py-2 focus:font-display focus:text-sm focus:font-semibold"
      >
        Skip to content
      </a>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />
      <MobileSidebar open={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div
        className={`flex min-h-screen flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'lg:pl-[92px]' : 'lg:pl-[272px]'
        }`}
      >
        <Topbar
          onOpenNav={() => setMobileOpen(true)}
          onSignOut={() => void onSignOut()}
          signingOut={signingOut}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 px-4 py-6 outline-none sm:px-6 sm:py-7 lg:px-8"
        >
          <div className="mx-auto w-full max-w-7xl">
            <Outlet />
          </div>
        </main>
        <footer className="mx-4 mb-3 border-t border-rule/60 px-2 py-3 text-[12px] text-ink-3 sm:mx-6 lg:mx-8">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2">
            <span className="font-display font-semibold uppercase tracking-[0.14em] text-ink-3">
              AEGENTIX
            </span>
            <span>Intelligent Agents. Secured Actions. · Every sensitive action is authorized server-side.</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
