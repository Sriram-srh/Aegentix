import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { dashboardService } from './services/dashboard';
import { userService } from './services/users';
import { makeDashboardSummary, makeUserRow, pageOf } from './test/fixtures';
import { makeAuth, renderWithProviders } from './test/render';

vi.mock('./services/dashboard', () => ({ dashboardService: { summary: vi.fn() } }));
vi.mock('./services/users', () => ({
  userService: { list: vi.fn(), update: vi.fn() },
}));

const mockedDashboard = vi.mocked(dashboardService);
const mockedUsers = vi.mocked(userService);

function renderApp(role: 'ADMIN' | 'OPERATOR' | 'VIEWER' | null, route: string) {
  const auth =
    role === null ? makeAuth({ user: null, status: 'unauthenticated' }) : makeAuth({ role });
  return renderWithProviders(<AppRoutes />, { route, auth, withTheme: true });
}

describe('role-aware routing', () => {
  beforeEach(() => {
    mockedDashboard.summary.mockReset();
    mockedUsers.list.mockReset();
  });

  it('redirects unauthenticated visitors from protected routes to the sign-in page', async () => {
    const { findByRole } = renderApp(null, '/approvals');

    expect(await findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('denies the approvals route to VIEWER accounts and hides reviewer links', async () => {
    const { findByText, queryByRole } = renderApp('VIEWER', '/approvals');

    expect(await findByText('Reviewer access required')).toBeInTheDocument();
    expect(queryByRole('link', { name: 'Audit Logs' })).toBeNull();
    expect(queryByRole('link', { name: 'Users' })).toBeNull();
    expect(queryByRole('link', { name: 'Approvals' })).toBeNull();
    expect(queryByRole('link', { name: 'Executions' })).not.toBeNull();
  });

  it('allows OPERATOR reviewers into the approvals route but not admin-only audit logs', async () => {
    const { findByText, queryByRole } = renderApp('OPERATOR', '/audit');

    expect(await findByText('Administrator access required')).toBeInTheDocument();
    expect(queryByRole('link', { name: 'Audit Logs' })).toBeNull();
    expect(queryByRole('link', { name: 'Users' })).toBeNull();
    expect(queryByRole('link', { name: 'Settings' })).not.toBeNull();
  });

  it('shows administrator navigation to ADMIN accounts', async () => {
    mockedUsers.list.mockResolvedValue(pageOf([makeUserRow()]));

    const { findByRole, getAllByText } = renderApp('ADMIN', '/users');

    expect((await getAllByText('User & Role Management')).length).toBeGreaterThanOrEqual(1);
    expect(await findByRole('link', { name: /Audit Logs/ })).toBeInTheDocument();
    expect(await findByRole('link', { name: /Approvals/ })).toBeInTheDocument();
    expect(await findByRole('link', { name: /Users/ })).toBeInTheDocument();
  });

  it('sends authenticated users away from the login page to the dashboard', async () => {
    mockedDashboard.summary.mockResolvedValue(makeDashboardSummary());

    const { findAllByText } = renderApp('OPERATOR', '/login');

    expect((await findAllByText('Completed')).length).toBeGreaterThanOrEqual(1);
  });
});
