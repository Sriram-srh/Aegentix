import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { useAuth } from './hooks/useAuth';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { BrandLogo } from './components/common/BrandLogo';
import { Spinner } from './components/common/States';
import { AccessDenied } from './components/common/AccessDenied';
import type { Role } from './types/user';
import { LoginPage, sanitizeRedirect } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { AgentChatPage } from './pages/AgentChatPage';
import { ToolsPage } from './pages/ToolsPage';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { ExecutionsPage } from './pages/ExecutionsPage';
import { ExecutionDetailPage } from './pages/ExecutionDetailPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';

function BootScreen() {
  return (
    <div className="app-canvas flex min-h-screen items-center justify-center px-5">
      <div
        role="status"
        aria-live="polite"
        className="glass-primary flex items-center gap-4 px-6 py-5"
      >
        <BrandLogo size="sm" />
        <div className="flex items-center gap-2.5 border-l border-rule/75 pl-4">
          <Spinner className="h-4 w-4 text-accent" />
          <p className="text-xs font-medium text-ink-2">Verifying your session…</p>
        </div>
      </div>
    </div>
  );
}

/** Only authenticated users may pass; preserves the intended destination. */
function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <BootScreen />;
  if (status !== 'authenticated') {
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }
  return <Outlet />;
}

/** Signed-in users are redirected away from login/register. */
function GuestOnly() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <BootScreen />;
  if (status === 'authenticated') {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={sanitizeRedirect(from)} replace />;
  }
  return <Outlet />;
}

interface RequireRoleProps {
  roles: Role[];
  title: string;
  message: string;
}

/** In-shell notice for routes that are not available to the current role. */
function RequireRole({ roles, title, message }: RequireRoleProps) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return <AccessDenied title={title} message={message} />;
  }
  return <Outlet />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<GuestOnly />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/agent" element={<AgentChatPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route
            element={
              <RequireRole
                roles={['ADMIN', 'OPERATOR']}
                title="Reviewer access required"
                message="Pending approvals are reviewed by operators and administrators. Your viewer account can follow its own requests from the execution ledger."
              />
            }
          >
            <Route path="/approvals" element={<ApprovalsPage />} />
          </Route>
          <Route path="/executions" element={<ExecutionsPage />} />
          <Route path="/executions/:executionId" element={<ExecutionDetailPage />} />
          <Route
            element={
              <RequireRole
                roles={['ADMIN']}
                title="Administrator access required"
                message="This area is limited to administrators."
              />
            }
          >
            <Route path="/audit" element={<AuditLogsPage />} />
            <Route path="/users" element={<UsersPage />} />
          </Route>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
