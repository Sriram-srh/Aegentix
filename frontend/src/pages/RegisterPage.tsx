import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, Lock, Mail, User, UserPlus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { Button } from '../components/common/Button';
import { TextInput } from '../components/common/Fields';
import { errorMessage } from '../utils/errors';

const USERNAME_RE = /^[a-z0-9_.-]{3,50}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldErrors {
  username?: string;
  email?: string;
  password?: string;
  confirm?: string;
}

export function validateRegistration(values: {
  username: string;
  email: string;
  password: string;
  confirm: string;
}): FieldErrors {
  const errors: FieldErrors = {};
  const username = values.username.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) {
    errors.username = 'Use 3–50 lowercase letters, numbers, dots, dashes or underscores.';
  }
  const email = values.email.trim();
  if (!EMAIL_RE.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  const password = values.password;
  if (password.length < 12) {
    errors.password = 'Use at least 12 characters.';
  } else if (password.length > 128) {
    errors.password = 'Use at most 128 characters.';
  } else if (password.trim() !== password) {
    errors.password = 'Do not start or end the password with whitespace.';
  }
  if (!errors.password && values.confirm !== password) {
    errors.confirm = 'The passwords do not match.';
  }
  return errors;
}

export function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const passwordChecks = useMemo(
    () => [
      { label: 'At least 12 characters', ok: password.length >= 12 && password.length <= 128 },
      {
        label: 'No leading or trailing whitespace',
        ok: password.length > 0 && password.trim() === password,
      },
      { label: 'Passwords match', ok: password.length > 0 && confirm === password },
    ],
    [password, confirm],
  );

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validateRegistration({ username, email, password, confirm });
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const user = await register({
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        password,
      });
      toast.success('Account created', `Sign in as ${user.username} to continue.`);
      navigate('/login', { replace: true, state: { registered: user.username } });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-ink sm:text-[30px]">
        Create your account
      </h1>
      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">
        New accounts start as viewers. An administrator can grant operator or admin access after you
        register.
      </p>

      {formError ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger/45 bg-danger-soft/75 px-3.5 py-3 text-sm leading-relaxed text-ink"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="break-words">{formError}</span>
        </div>
      ) : null}

      <form onSubmit={(event) => void onSubmit(event)} noValidate className="mt-6 space-y-4">
        <TextInput
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="e.g. maya.ops"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={fieldErrors.username}
          hint="Lowercase letters, numbers, dot, dash or underscore."
          disabled={submitting}
          required
          leading={<User aria-hidden="true" className="h-4 w-4" />}
        />
        <TextInput
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors.email}
          disabled={submitting}
          required
          leading={<Mail aria-hidden="true" className="h-4 w-4" />}
        />
        <TextInput
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 12 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          disabled={submitting}
          required
          leading={<Lock aria-hidden="true" className="h-4 w-4" />}
        />
        {password.length > 0 ? (
          <ul className="grid gap-1 sm:grid-cols-1" aria-label="Password requirements">
            {passwordChecks.map((check) => (
              <li
                key={check.label}
                className={`flex items-center gap-1.5 text-[13px] ${check.ok ? 'text-ok' : 'text-ink-3'}`}
              >
                <Check
                  aria-hidden="true"
                  className={`h-3.5 w-3.5 ${check.ok ? 'opacity-100' : 'opacity-30'}`}
                />
                <span>
                  {check.label}
                  <span className="sr-only">{check.ok ? ' — met' : ' — not met yet'}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <TextInput
          label="Confirm password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat your password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={fieldErrors.confirm}
          disabled={submitting}
          required
          leading={<Lock aria-hidden="true" className="h-4 w-4" />}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
          icon={<UserPlus aria-hidden="true" className="h-4 w-4" />}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <div className="mt-6 border-t border-rule/75 pt-5 text-center text-sm text-ink-2">
        <p>
          Already registered?{' '}
          <Link to="/login" className="link-accent">
            Sign in
          </Link>
          .
        </p>
        <p className="mt-1 text-[12.5px] text-ink-3">New accounts start as viewers.</p>
      </div>
    </div>
  );
}
