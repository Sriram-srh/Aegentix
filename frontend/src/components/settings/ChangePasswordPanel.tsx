import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, KeyRound, Lock } from 'lucide-react';
import { authService } from '../../services/auth';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { Button } from '../common/Button';
import { TextInput } from '../common/Fields';
import { Panel, PanelHeader } from '../common/Panel';
import { errorMessage } from '../../utils/errors';

/** Self-service password change panel available to all authenticated roles (own account only). */
export function ChangePasswordPanel() {
  const { logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    current?: string;
    next?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    if (!currentPassword) errors.current = 'Enter your current password.';
    if (newPassword.length < 12) errors.next = 'Use at least 12 characters.';
    else if (newPassword.length > 128) errors.next = 'Use at most 128 characters.';
    else if (newPassword.trim() !== newPassword) {
      errors.next = 'Do not start or end the password with whitespace.';
    }
    if (!errors.next && confirmPassword !== newPassword) {
      errors.confirm = 'The passwords do not match.';
    }
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await authService.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      toast.success(
        'Password changed',
        'All active sessions were invalidated. Sign in again with your new password.',
      );
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel>
      <PanelHeader
        eyebrow="Account security"
        title="Change password"
        description="Update your own password. Changing your password invalidates all active sessions and JWT tokens."
        actions={<KeyRound aria-hidden="true" className="h-4 w-4 text-accent" />}
      />
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-4 p-5">
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-danger/45 bg-danger-soft/75 px-3.5 py-3 text-sm leading-relaxed text-ink"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <span className="break-words">{formError}</span>
          </div>
        ) : null}

        <TextInput
          label="Current password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your current password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          error={fieldErrors.current}
          disabled={submitting}
          required
          leading={<Lock aria-hidden="true" className="h-4 w-4" />}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            label="New password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 12 characters"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            error={fieldErrors.next}
            disabled={submitting}
            required
            leading={<Lock aria-hidden="true" className="h-4 w-4" />}
          />

          <TextInput
            label="Confirm new password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat new password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            error={fieldErrors.confirm}
            disabled={submitting}
            required
            leading={<Lock aria-hidden="true" className="h-4 w-4" />}
          />
        </div>

        {newPassword.length > 0 ? (
          <ul className="flex flex-wrap gap-x-5 gap-y-1" aria-label="Password requirements">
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

        <div className="flex justify-end border-t border-rule/75 pt-4">
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            icon={<KeyRound aria-hidden="true" className="h-4 w-4" />}
          >
            {submitting ? 'Updating password…' : 'Update password'}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
