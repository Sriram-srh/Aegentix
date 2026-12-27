import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthLayout } from './AuthLayout';
import { makeAuth, renderWithProviders } from '../test/render';

describe('AuthLayout', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('allows theme switching before sign-in and remembers the selection', async () => {
    const { user, getByRole } = renderWithProviders(
      <Routes>
        <Route element={<AuthLayout />}>
          <Route path="/" element={<p>Sign in form</p>} />
        </Route>
      </Routes>,
      { auth: makeAuth({ user: null }), withTheme: true },
    );

    await user.click(getByRole('button', { name: 'Switch to dark theme' }));

    expect(document.documentElement).toHaveClass('dark');
    expect(window.localStorage.getItem('aegentix-theme')).toBe('dark');
    expect(getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });
});
