import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { setCsrfToken, setUnauthorizedHandler } from '../api/client';
import { authService } from '../services/auth';
import type { LoginRequest, RegisterRequest } from '../types/auth';
import type { User } from '../types/user';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  /** True when a protected request returned 401 and the session was cleared. */
  sessionExpired: boolean;
  login: (payload: LoginRequest) => Promise<User>;
  register: (payload: RegisterRequest) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<User | null>;
  clearSessionExpired: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearLocalSession = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
    setStatus('unauthenticated');
  }, []);

  const refresh = useCallback(async (): Promise<User | null> => {
    try {
      const response = await authService.me();
      if (response.csrf_token) setCsrfToken(response.csrf_token);
      if (!mountedRef.current) return response.user;
      setUser(response.user);
      setStatus('authenticated');
      setSessionExpired(false);
      return response.user;
    } catch {
      if (!mountedRef.current) return null;
      clearLocalSession();
      return null;
    }
  }, [clearLocalSession]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Any protected API call that returns 401 drops the local session.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearLocalSession();
      setSessionExpired(true);
    });
    return () => setUnauthorizedHandler(null);
  }, [clearLocalSession]);

  const login = useCallback(async (payload: LoginRequest): Promise<User> => {
    const response = await authService.login(payload);
    setCsrfToken(response.csrf_token);
    setUser(response.user);
    setStatus('authenticated');
    setSessionExpired(false);
    return response.user;
  }, []);

  const register = useCallback(async (payload: RegisterRequest): Promise<User> => {
    // Registration never signs the user in; the backend creates VIEWER accounts only.
    return authService.register(payload);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authService.logout();
    } catch {
      // Even if the server call fails (expired session, network), clear local state.
    } finally {
      clearLocalSession();
      setSessionExpired(false);
    }
  }, [clearLocalSession]);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      sessionExpired,
      login,
      register,
      logout,
      refresh,
      clearSessionExpired,
    }),
    [status, user, sessionExpired, login, register, logout, refresh, clearSessionExpired],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
