import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, KeyRound, Lock } from 'lucide-react';
import { authService } from '../services/auth';
import { Button } from '../components/common/Button';
import { TextInput } from '../components/common/Fields';
import { errorMessage } from '../utils/errors';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(() => searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    token?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedMessage, setCompletedMessage] = useState<string | null>(null);

  const checks = useMemo(
    () => [
      { label: 'At least 12 characters', ok: newPassword.length >= 12 && newPassword.length <= 128 },
      {
        label: 'No leading or trailing whitespace',
        ok: newPassword.length > 0 && newPassword.trim() === newPassword,
      },
      {
        label: 'Passwords match',
        ok: newPassword.length > 0 && confirmPassword === newPassword,
      },
    ],
    [newPassword, confirmPassword],
  );

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: typeof fieldErrors = {};
    if (token.trim().length < 16) errors.token = 'Enter the reset token from your reset link.';
    if (newPassword.length < 12) errors.newPassword = 'Use at least 12 characters.';
    else if (newPassword.length > 128) errors.newPassword = 'Use at most 128 characters.';
    else if (newPassword.trim() !== newPassword) {
      errors.newPassword = 'Do not start or end the password with whitespace.';
    }
    if (!errors.newPassword && confirmPassword !== newPassword) {
      errors.confirmPassword = 'The passwords do not match.';
    }
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const res = await authService.resetPassword({
        token: token.trim(),
        new_password: newPassword,
      });
      setCompletedMessage(res.message);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-ink sm:text-[30px]">
        Set a new password
      </h1>
      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">
        Use your single-use admin-approved reset token to choose a new password. Existing sessions
        will be invalidated.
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

      {completedMessage ? (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-ok/35 bg-ok-soft/75 p-4 text-sm leading-relaxed text-ink"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ok" />
            <div>
              <p className="font-display font-semibold text-ink">Password updated</p>
              <p className="mt-1 text-ink-2">{completedMessage}</p>
              <Link
                to="/login"
                className="btn-orange-gradient mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 font-display text-sm font-semibold"
              >
                Sign in with new password
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="mt-5 space-y-3.5">
          <TextInput
            label="Reset token"
            name="token"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste single-use reset token"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            error={fieldErrors.token}
            disabled={submitting}
            required
            leading={<KeyRound aria-hidden="true" className="h-4 w-4" />}
          />

          <TextInput
            label="New password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 12 characters"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            error={fieldErrors.newPassword}
            disabled={submitting}
            required
            leading={<Lock aria-hidden="true" className="h-4 w-4" />}
          />

          {newPassword.length > 0 ? (
            <ul className="grid gap-1" aria-label="Password requirements">
              {checks.map((check) => (
                <li
                  key={check.label}
                  className={`flex items-center gap-1.5 text-[12.5px] ${check.ok ? 'text-ok' : 'text-ink-3'}`}
                >
                  <Check
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 ${check.ok ? 'opacity-100' : 'opacity-30'}`}
                  />
                  <span>{check.label}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <TextInput
            label="Confirm new password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat your new password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            error={fieldErrors.confirmPassword}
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
            icon={<KeyRound aria-hidden="true" className="h-4 w-4" />}
          >
            {submitting ? 'Updating password…' : 'Set new password'}
          </Button>
        </form>
      )}

      <div className="mt-5 border-t border-rule/75 pt-4 text-center text-sm text-ink-2">
        <Link to="/login" className="link-accent inline-flex items-center gap-1.5">
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
