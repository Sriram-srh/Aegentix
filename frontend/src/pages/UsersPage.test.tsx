import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { userService } from '../services/users';
import { makeUserRow, pageOf } from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { UsersPage } from './UsersPage';

vi.mock('../services/users', () => ({
  userService: { list: vi.fn(), update: vi.fn() },
}));

const mocked = vi.mocked(userService);

describe('UsersPage', () => {
  beforeEach(() => {
    mocked.list.mockReset();
    mocked.update.mockReset();
  });

  it('lists accounts with role and status, marking the signed-in admin', async () => {
    mocked.list.mockResolvedValue(
      pageOf([
        makeUserRow({ id: 1, username: 'admin', email: 'admin@example.com', role: 'ADMIN' }),
        makeUserRow({ id: 2, username: 'maya.operator', role: 'OPERATOR' }),
        makeUserRow({ id: 3, username: 'victor.viewer', role: 'VIEWER', is_active: false }),
      ]),
    );

    const { findByText, findAllByText, findByRole } = renderWithProviders(<UsersPage />, {
      auth: makeAuth({ role: 'ADMIN', user: { ...makeAuth().user!, id: 1, username: 'admin' } }),
    });

    expect(await findByText('maya.operator')).toBeInTheDocument();
    expect(await findByText('victor.viewer')).toBeInTheDocument();
    expect((await findAllByText('Administrator')).length).toBeGreaterThanOrEqual(1);
    expect((await findAllByText('Viewer')).length).toBeGreaterThanOrEqual(1);
    expect(await findByText('Inactive')).toBeInTheDocument();
    expect(await findByText('You')).toBeInTheDocument();

    const edit = await findByRole('button', { name: 'Edit maya.operator' });
    expect(edit).toBeInTheDocument();
  });

  it('opens the edit dialog for another user', async () => {
    mocked.list.mockResolvedValue(
      pageOf([
        makeUserRow({ id: 1, username: 'admin', role: 'ADMIN' }),
        makeUserRow({ id: 2, username: 'maya.operator', role: 'OPERATOR' }),
      ]),
    );

    const { user, findByRole, findByText } = renderWithProviders(<UsersPage />, {
      auth: makeAuth({ role: 'ADMIN', user: { ...makeAuth().user!, id: 1, username: 'admin' } }),
    });

    await user.click(await findByRole('button', { name: 'Edit maya.operator' }));
    expect(await findByText('Review change')).toBeInTheDocument();
    expect(await findByText(/Adjust the role or account status/)).toBeInTheDocument();
  });

  it('shows a safe error state with retry when the list fails', async () => {
    mocked.list
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Users unavailable.'))
      .mockResolvedValueOnce(pageOf([makeUserRow({ username: 'recovered.user' })]));

    const { user, findByRole, findByText } = renderWithProviders(<UsersPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('Users unavailable.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect(await findByText('recovered.user')).toBeInTheDocument();
  });

  it('shows the empty state when no accounts exist', async () => {
    mocked.list.mockResolvedValue(pageOf([], { total: 0 }));

    const { findByText } = renderWithProviders(<UsersPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    expect(await findByText('No users found')).toBeInTheDocument();
  });
});
