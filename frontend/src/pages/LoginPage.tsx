import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, LogIn } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/common/Button';
import { TextInput } from '../components/common/Fields';
import { errorMessage } from '../utils/errors';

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
  const [showPassword, setShowPassword] = useState(false);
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
      <p className="eyebrow mb-2">Secure sign in</p>
      <h1 className="font-display text-[32px] font-extrabold leading-[1.05] tracking-[-0.025em] text-ink">
        Sign in to the console
      </h1>
      <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2">
        Use your username or email. Your session is held in an HttpOnly cookie and never stored in
        browser storage.
      </p>

      {state?.registered ? (
        <div
          role="status"
          className="mt-5 border border-ok/45 bg-ok-soft/60 px-3.5 py-2.5 text-sm leading-relaxed text-ink"
        >
          Account <span className="font-mono font-semibold">{state.registered}</span> was created.
          Sign in to continue.
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 border border-danger/50 bg-danger-soft/60 px-3.5 py-3 text-sm leading-relaxed text-ink"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="break-words">{formError}</span>
        </div>
      ) : null}

      <form onSubmit={(event) => void onSubmit(event)} noValidate className="mt-6 space-y-4">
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
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="inline-flex h-8 w-8 items-center justify-center text-ink-3 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Eye aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          }
        />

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

      <p className="mt-6 border-t border-rule pt-5 text-sm text-ink-2">
        No account yet?{' '}
        <Link to="/register" className="link-accent">
          Register for access
        </Link>
        . New accounts start as viewers.
      </p>
    </div>
  );
}
