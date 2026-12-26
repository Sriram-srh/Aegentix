import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { makeAuth, renderWithProviders } from '../test/render';
import { RegisterPage, validateRegistration } from './RegisterPage';
import { LoginPage } from './LoginPage';

vi.mock('../hooks/useAuth', () => ({ useAuth: vi.fn() }));
const mockUseAuth = vi.mocked(useAuth);

const VALID = {
  username: 'maya.ops',
  email: 'maya@example.com',
  password: 'correct-horse-battery',
  confirm: 'correct-horse-battery',
};

describe('validateRegistration', () => {
  it('accepts valid lowercase registrations', () => {
    expect(validateRegistration(VALID)).toEqual({});
  });

  it('rejects invalid usernames, emails and weak passwords', () => {
    const errors = validateRegistration({
      username: 'Bad Name!',
      email: 'not-an-email',
      password: 'short',
      confirm: 'different',
    });
    expect(errors.username).toBeDefined();
    expect(errors.email).toBeDefined();
    expect(errors.password).toContain('at least 12');
  });

  it('rejects mismatched, overly long and whitespace-padded passwords', () => {
    expect(validateRegistration({ ...VALID, confirm: 'mismatch-password-123' }).confirm).toContain(
      'do not match',
    );
    expect(
      validateRegistration({ ...VALID, password: 'x'.repeat(129), confirm: 'x'.repeat(129) })
        .password,
    ).toContain('at most 128');
    const padded = ' correct-horse-battery ';
    expect(
      validateRegistration({ ...VALID, password: padded, confirm: padded }).password,
    ).toContain('whitespace');
  });
});

function routes() {
  return (
    <Routes>
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/login" element={<LoginPage />} />
    </Routes>
  );
}

describe('RegisterPage', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue(makeAuth({ user: null }));
  });

  it('shows client-side validation errors and does not submit', async () => {
    const auth = makeAuth({ user: null });
    auth.register = vi.fn();
    mockUseAuth.mockReturnValue(auth);
    const { user, getByRole, findByText, getByLabelText } = renderWithProviders(routes(), {
      route: '/register',
      auth,
    });

    await user.type(getByLabelText('Username'), 'x');
    await user.type(getByLabelText('Email'), 'bad');
    await user.type(getByLabelText('Password'), 'short');
    await user.click(getByRole('button', { name: 'Create account' }));

    expect(await findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('registers a viewer account and sends the user to sign in', async () => {
    const auth = makeAuth({ user: null });
    auth.register = vi.fn().mockResolvedValue({
      id: 5,
      username: 'maya.ops',
      email: 'maya@example.com',
      role: 'VIEWER',
      is_active: true,
      created_at: '2026-12-25T10:00:00Z',
      updated_at: '2026-12-25T10:00:00Z',
    });
    mockUseAuth.mockReturnValue(auth);
    const { user, getByRole, getByLabelText, findByText } = renderWithProviders(routes(), {
      route: '/register',
      auth,
    });

    await user.type(getByLabelText('Username'), 'Maya.Ops');
    await user.type(getByLabelText('Email'), 'Maya@Example.com');
    await user.type(getByLabelText('Password'), VALID.password);
    await user.type(getByLabelText('Confirm password'), VALID.password);
    await user.click(getByRole('button', { name: 'Create account' }));

    expect(auth.register).toHaveBeenCalledWith({
      username: 'maya.ops',
      email: 'maya@example.com',
      password: VALID.password,
    });
    expect(await findByText(/was created/)).toBeInTheDocument();
  });

  it('surfaces a duplicate-account API error', async () => {
    const auth = makeAuth({ user: null });
    auth.register = vi
      .fn()
      .mockRejectedValue(
        new ApiError(409, 'ACCOUNT_EXISTS', 'That username or email is already registered.'),
      );
    mockUseAuth.mockReturnValue(auth);
    const { user, getByRole, getByLabelText, findByRole } = renderWithProviders(routes(), {
      route: '/register',
      auth,
    });

    await user.type(getByLabelText('Username'), VALID.username);
    await user.type(getByLabelText('Email'), VALID.email);
    await user.type(getByLabelText('Password'), VALID.password);
    await user.type(getByLabelText('Confirm password'), VALID.password);
    await user.click(getByRole('button', { name: 'Create account' }));

    expect(await findByRole('alert')).toHaveTextContent('already registered');
  });
});
