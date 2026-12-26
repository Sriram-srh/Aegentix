import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { dashboardService } from '../services/dashboard';
import { makeDashboardSummary } from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { DashboardPage } from './DashboardPage';

vi.mock('../services/dashboard', () => ({
  dashboardService: { summary: vi.fn() },
}));

const mocked = vi.mocked(dashboardService);

describe('DashboardPage', () => {
  beforeEach(() => {
    mocked.summary.mockReset();
  });

  it('renders role-scoped metrics, recent executions and reviewer queue links', async () => {
    mocked.summary.mockResolvedValue(makeDashboardSummary());

    const { findByText, findAllByText, getAllByText, getByRole, findByRole } = renderWithProviders(
      <DashboardPage />,
      { auth: makeAuth({ role: 'ADMIN' }) },
    );

    expect((await findAllByText('Completed')).length).toBeGreaterThanOrEqual(1);
    expect(getAllByText('12').length).toBeGreaterThanOrEqual(1);
    expect(getAllByText('delete_record').length).toBeGreaterThanOrEqual(1);
    expect(await findByRole('link', { name: /Open queue/ })).toBeInTheDocument();
    expect(await findByText('What your role can do')).toBeInTheDocument();
    expect(getByRole('link', { name: /Review execution history/ })).toBeInTheDocument();
  });

  it('shows non-reviewers the reviewer-access explanation instead of the queue', async () => {
    mocked.summary.mockResolvedValue(
      makeDashboardSummary({
        role: 'VIEWER',
        can_review_approvals: false,
        can_manage_tools: false,
        can_manage_users: false,
        can_read_audit: false,
        recent_pending_approvals: [],
        pending_approvals_for_me: 0,
      }),
    );

    const { findByText, queryByRole } = renderWithProviders(<DashboardPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByText('Reviewer access required')).toBeInTheDocument();
    expect(queryByRole('link', { name: /Open queue/ })).toBeNull();
  });

  it('shows a structured error state with retry', async () => {
    mocked.summary
      .mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Dashboard offline.'))
      .mockResolvedValueOnce(makeDashboardSummary());

    const { user, findByRole, findByText } = renderWithProviders(<DashboardPage />, {
      auth: makeAuth({ role: 'OPERATOR' }),
    });

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('Dashboard offline.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect(await findByText('What your role can do')).toBeInTheDocument();
  });
});
