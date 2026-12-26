import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { makeAuth, renderWithProviders } from '../test/render';
import { LoginPage, sanitizeRedirect } from './LoginPage';

vi.mock('../hooks/useAuth', () => ({ useAuth: vi.fn() }));

const mockUseAuth = vi.mocked(useAuth);

function loginRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<p>Dashboard destination</p>} />
    </Routes>
  );
}

describe('sanitizeRedirect', () => {
  it('only allows same-origin absolute paths', () => {
    expect(sanitizeRedirect('/executions/7')).toBe('/executions/7');
    expect(sanitizeRedirect('//evil.example')).toBe('/');
    expect(sanitizeRedirect('https://evil.example')).toBe('/');
    expect(sanitizeRedirect('/login')).toBe('/');
    expect(sanitizeRedirect('/register')).toBe('/');
    expect(sanitizeRedirect(null)).toBe('/');
  });
});

describe('LoginPage', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue(makeAuth({ user: null }));
  });

  it('validates required fields before calling the API', async () => {
    const auth = makeAuth({ user: null });
    mockUseAuth.mockReturnValue(auth);
    const { user, getByRole, findByText } = renderWithProviders(loginRoutes(), {
      route: '/login',
      auth,
    });

    await user.click(getByRole('button', { name: 'Sign in' }));
    expect(await findByText('Enter your username or email.')).toBeInTheDocument();
    expect(await findByText('Enter your password.')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('signs in and navigates to the destination', async () => {
    const auth = makeAuth({ user: null });
    auth.login = vi.fn().mockResolvedValue(makeAuth().user);
    mockUseAuth.mockReturnValue(auth);
    const { user, getByLabelText, getByRole, findByText } = renderWithProviders(loginRoutes(), {
      route: '/login',
      auth,
    });

    await user.type(getByLabelText('Username or email'), 'admin');
    await user.type(getByLabelText('Password'), 'Strong-Local-Admin-Pass-2026!');
    await user.click(getByRole('button', { name: 'Sign in' }));

    expect(auth.login).toHaveBeenCalledWith({
      username: 'admin',
      password: 'Strong-Local-Admin-Pass-2026!',
    });
    expect(await findByText('Dashboard destination')).toBeInTheDocument();
  });

  it('shows the structured API error message on failure', async () => {
    const auth = makeAuth({ user: null });
    auth.login = vi
      .fn()
      .mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.'));
    mockUseAuth.mockReturnValue(auth);
    const { user, getByLabelText, getByRole, findByRole } = renderWithProviders(loginRoutes(), {
      route: '/login',
      auth,
    });

    await user.type(getByLabelText('Username or email'), 'admin');
    await user.type(getByLabelText('Password'), 'wrong-password');
    await user.click(getByRole('button', { name: 'Sign in' }));

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('Invalid username or password.');
  });

  it('toggles password visibility with an accessible button', async () => {
    const { user, getByLabelText, getByRole } = renderWithProviders(loginRoutes(), {
      route: '/login',
      auth: makeAuth({ user: null }),
    });
    const password = getByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(getByRole('button', { name: 'Hide password' })).toBeInTheDocument();
  });
});
