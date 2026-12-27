import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/common/Button';
import { TextInput } from '../components/common/Fields';
import { errorMessage } from '../utils/errors';

type DemoRole = 'ADMIN' | 'OPERATOR' | 'VIEWER';

const DEMO_CREDENTIALS: Record<
  DemoRole,
  { label: string; username: string; password: string }
> = {
  ADMIN: {
    label: 'Admin',
    username: 'demo_admin',
    password: 'Testing@1122',
  },
  OPERATOR: {
    label: 'Operator',
    username: 'demo_operator',
    password: 'Testing@1122',
  },
  VIEWER: {
    label: 'Viewer',
    username: 'demo_viewer',
    password: 'Testing@1122',
  },
};

interface LoginLocationState {
  from?: string;
  registered?: string;
}

export function sanitizeRedirect(from: unknown): string {
  if (typeof from !== 'string') return '/';
  if (
    !from.startsWith('/') ||
    from.startsWith('//') ||
    from.startsWith('/login') ||
    from.startsWith('/register')
  ) {
    return '/';
  }
  return from;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LoginLocationState | null) ?? null;

  const [username, setUsername] = useState(state?.registered ?? '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedDemoRole, setSelectedDemoRole] = useState<DemoRole | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: { username?: string; password?: string } = {};
    if (!username.trim()) nextErrors.username = 'Enter your username or email.';
    if (!password) nextErrors.password = 'Enter your password.';
    setFieldErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await login({ username: username.trim(), password });
      navigate(sanitizeRedirect(state?.from), { replace: true });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-ink sm:text-[30px]">
        Sign in to <span className="text-accent">AEGENTIX</span>
      </h1>
      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">
        Continue to your AI Operations Console
      </p>

      {state?.registered ? (
        <div
          role="status"
          className="mt-5 rounded-xl border border-ok/40 bg-ok-soft/75 px-3.5 py-2.5 text-sm leading-relaxed text-ink"
        >
          Account <span className="font-mono font-semibold">{state.registered}</span> was created.
          Sign in to continue.
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger/45 bg-danger-soft/75 px-3.5 py-3 text-sm leading-relaxed text-ink"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="break-words">{formError}</span>
        </div>
      ) : null}

      <form onSubmit={(event) => void onSubmit(event)} noValidate className="mt-5 space-y-3.5">
        <TextInput
          label="Username or email"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="e.g. maya.ops"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={fieldErrors.username}
          disabled={submitting}
          required
          leading={<Mail aria-hidden="true" className="h-4 w-4" />}
        />
        <TextInput
          label="Password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          placeholder="Your password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          disabled={submitting}
          required
          leading={<Lock aria-hidden="true" className="h-4 w-4" />}
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Eye aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          }
        />

        <div className="flex items-center justify-between gap-3 pt-0.5 text-[13.5px]">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-ink-2">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="h-4 w-4 rounded border-rule-strong accent-[#F4510B]"
            />
            <span>Remember me</span>
          </label>
          <Link to="/forgot-password" className="link-accent font-medium">
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
          icon={<LogIn aria-hidden="true" className="h-4 w-4" />}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      {/* Role-based demo credentials (stripped from production builds) */}
      {import.meta.env.DEV ? (
        <div className="mt-4 rounded-2xl border border-rule/75 bg-paper-2/45 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-display text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-2">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
              Demo roles
            </span>
            <div className="flex items-center gap-1.5">
              {(['ADMIN', 'OPERATOR', 'VIEWER'] as const).map((role) => {
                const active = selectedDemoRole === role;
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setSelectedDemoRole(active ? null : role)}
                    aria-pressed={active}
                    className={`rounded-lg px-2.5 py-1 font-display text-[11.5px] font-semibold transition-all ${
                      active
                        ? 'bg-accent text-white shadow-sm'
                        : 'border border-rule bg-paper-2/80 text-ink-2 hover:border-accent/40 hover:text-ink'
                    }`}
                  >
                    {DEMO_CREDENTIALS[role].label}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedDemoRole ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-rule/70 pt-2.5 text-[12px]">
              <div className="space-y-0.5 font-mono text-ink-2">
                <p>
                  Username:{' '}
                  <span className="font-semibold text-ink">
                    {DEMO_CREDENTIALS[selectedDemoRole].username}
                  </span>
                </p>
                <p>
                  Password:{' '}
                  <span className="font-semibold text-ink">
                    {DEMO_CREDENTIALS[selectedDemoRole].password}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const creds = DEMO_CREDENTIALS[selectedDemoRole];
                  setUsername(creds.username);
                  setPassword(creds.password);
                  setFieldErrors({});
                  setFormError(null);
                }}
                className="rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-1 font-display text-[11.5px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
              >
                Fill credentials
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 border-t border-rule/75 pt-4 text-center text-sm text-ink-2">
        <p>
          No account yet?{' '}
          <Link to="/register" className="link-accent">
            Register for access
          </Link>
          .
        </p>
        <p className="mt-1 text-[12.5px] text-ink-3">New accounts start as viewers.</p>
      </div>
    </div>
  );
}
