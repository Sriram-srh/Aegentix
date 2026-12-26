import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import type { Role, User } from '../types/user';

export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 1,
    username: 'admin',
    email: 'admin@example.com',
    role: 'ADMIN',
    is_active: true,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

export function makeAuth(
  overrides: Partial<AuthContextValue> & { role?: Role } = {},
): AuthContextValue {
  const { role = 'ADMIN', ...rest } = overrides;
  const user = rest.user === undefined ? makeUser({ role }) : rest.user;
  return {
    status: user ? 'authenticated' : 'unauthenticated',
    user,
    sessionExpired: false,
    login: vi.fn().mockResolvedValue(user),
    register: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(user),
    clearSessionExpired: vi.fn(),
    ...rest,
  };
}

export interface ProviderOptions extends RenderOptions {
  auth?: AuthContextValue | null;
  route?: string;
  withTheme?: boolean;
}

/** Render a component inside router, toast, optional theme and optional auth context. */
export function renderWithProviders(
  ui: ReactElement,
  { auth = makeAuth(), route = '/', withTheme = false, ...options }: ProviderOptions = {},
): RenderResult & { user: ReturnType<typeof userEvent.setup> } {
  function Wrapper({ children }: { children: ReactNode }) {
    const body = (
      <ToastProvider>
        {auth ? <AuthContext.Provider value={auth}>{children}</AuthContext.Provider> : children}
      </ToastProvider>
    );
    const themed = withTheme ? <ThemeProvider>{body}</ThemeProvider> : body;
    return <MemoryRouter initialEntries={[route]}>{themed}</MemoryRouter>;
  }
  return {
    ...render(ui, { wrapper: Wrapper, ...options }),
    user: userEvent.setup(),
  };
}

/** Render a route element at a path, e.g. `renderRoute('/executions/:id', routeAt)`. */
export function renderRoute(
  pattern: string,
  element: ReactElement,
  { route = '/', auth = makeAuth() }: { route?: string; auth?: AuthContextValue | null } = {},
) {
  return renderWithProviders(
    <Routes>
      <Route path={pattern} element={element} />
    </Routes>,
    { route, auth },
  );
}
