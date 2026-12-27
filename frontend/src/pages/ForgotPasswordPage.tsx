import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { authService } from '../services/auth';
import { Button } from '../components/common/Button';
import { TextAreaInput, TextInput } from '../components/common/Fields';
import { errorMessage } from '../utils/errors';

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [responseMessage, setResponseMessage] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = identifier.trim();
    if (trimmed.length < 3) {
      setFieldError('Enter your username or email address.');
      return;
    }
    setFieldError(null);
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await authService.forgotPassword({
        identifier: trimmed,
        reason: reason.trim() || undefined,
      });
      setResponseMessage(res.message);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-ink sm:text-[30px]">
        Reset your password
      </h1>
      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">
        Submit a password reset request. Active administrators will be notified to review and issue
        a single-use reset link.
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

      {responseMessage ? (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-ok/35 bg-ok-soft/75 p-4 text-sm leading-relaxed text-ink"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ok" />
            <div>
              <p className="font-display font-semibold text-ink">Reset request submitted</p>
              <p className="mt-1 text-ink-2">{responseMessage}</p>
              <p className="mt-2 text-xs text-ink-3">
                Once an administrator approves your request, open the single-use reset link they
                provide (or go to{' '}
                <Link to="/reset-password" className="link-accent">
                  Set new password
                </Link>
                ).
              </p>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="mt-5 space-y-4">
          <TextInput
            label="Username or email"
            name="identifier"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="e.g. demo_operator or you@example.com"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            error={fieldError}
            disabled={submitting}
            required
            leading={<Mail aria-hidden="true" className="h-4 w-4" />}
          />

          <TextAreaInput
            label="Reason"
            name="reason"
            optional
            rows={2}
            placeholder="Optional note for the administrator (e.g. forgot credentials)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={submitting}
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            icon={<KeyRound aria-hidden="true" className="h-4 w-4" />}
          >
            {submitting ? 'Submitting request…' : 'Request password reset'}
          </Button>
        </form>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-rule/75 pt-4 text-sm text-ink-2">
        <Link to="/login" className="link-accent inline-flex items-center gap-1.5">
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          Back to sign in
        </Link>
        <Link to="/reset-password" className="link-quiet text-xs">
          Have a reset token?
        </Link>
      </div>
    </div>
  );
}
