import { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { passwordResetService } from '../../services/passwordResets';
import { useToast } from '../../hooks/useToast';
import { Button } from '../common/Button';
import { CopyButton } from '../common/CopyButton';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { RoleBadge } from '../common/StatusBadge';
import type {
  ApprovePasswordResetResponse,
  PasswordResetRequestOut,
} from '../../types/passwordReset';
import type { Role } from '../../types/user';
import { errorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/format';

/** Admin-only panel showing pending password reset requests with approve/reject actions. */
export function PasswordResetRequestsPanel() {
  const toast = useToast();
  const [items, setItems] = useState<PasswordResetRequestOut[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvedResult, setApprovedResult] = useState<ApprovePasswordResetResponse | null>(null);

  const load = useCallback(async (mode: 'initial' | 'manual' = 'initial') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setRefreshing(true);
    try {
      const page = await passwordResetService.list({ status: 'PENDING', page: 1, page_size: 20 });
      setItems(page.items);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'manual') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load('initial');
  }, [load]);

  const onApprove = async (item: PasswordResetRequestOut) => {
    setBusyId(item.id);
    try {
      const res = await passwordResetService.approve(item.id);
      setApprovedResult(res);
      toast.success(
        'Reset link generated',
        `Single-use reset link issued for ${item.username}. Share it securely.`,
      );
      await load('manual');
    } catch (err) {
      toast.error('Could not approve reset request', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const onReject = async (item: PasswordResetRequestOut) => {
    setBusyId(item.id);
    try {
      await passwordResetService.reject(item.id);
      toast.info('Request rejected', `${item.username} has been notified.`);
      await load('manual');
    } catch (err) {
      toast.error('Could not reject reset request', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const resetUrl = approvedResult ? `${origin}${approvedResult.reset_path}` : '';

  return (
    <section
      aria-labelledby="password-reset-requests-heading"
      className="glass-primary overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rule/75 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-warn-soft text-warn">
            <KeyRound aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="flex items-center gap-2">
            <h2
              id="password-reset-requests-heading"
              className="font-display text-[17px] font-semibold text-ink"
            >
              Password reset requests
            </h2>
            {items && items.length > 0 ? (
              <span className="num inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1.5 font-display text-[11px] font-bold text-white">
                {items.length}
              </span>
            ) : null}
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void load('manual')}
          loading={refreshing}
          icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {approvedResult ? (
        <div
          role="status"
          className="m-5 rounded-2xl border border-ok/40 bg-ok-soft/75 p-4 text-sm leading-relaxed text-ink"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-display font-semibold text-ink">
                Single-use reset link ready for{' '}
                <span className="font-mono">{approvedResult.request.username}</span>
              </p>
              <p className="mt-1 text-xs text-ink-2">
                Expires {formatDateTime(approvedResult.expires_at)}. This link works once and lets
                the user set their own new password.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-rule bg-paper-2/85 px-3 py-2">
                <code className="min-w-0 flex-1 break-all font-mono text-xs text-ink">
                  {resetUrl}
                </code>
                <CopyButton value={resetUrl} label="Copy link" />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setApprovedResult(null)}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-2 hover:bg-paper-2/80 hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {loading && !items ? (
        <div className="p-5">
          <LoadingState label="Loading password reset requests…" rows={2} />
        </div>
      ) : error && !items ? (
        <div className="p-5">
          <ErrorState
            compact
            error={error}
            title="Could not load password reset requests"
            onRetry={() => void load('initial')}
          />
        </div>
      ) : !items || items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            compact
            icon={KeyRound}
            title="No pending password resets"
            description="Users who submit a forgot-password request will appear here for administrator review."
          />
        </div>
      ) : (
        <ul className="divide-y divide-rule/70">
          {items.map((item) => {
            const busy = busyId === item.id;
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-ink">
                      {item.username}
                    </span>
                    <RoleBadge role={item.user_role as Role} />
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    Requested <span className="font-mono">{formatDateTime(item.created_at)}</span>
                  </p>
                  {item.reason ? (
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-ink-2">
                      <ShieldAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                      <span>{item.reason}</span>
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => void onReject(item)}
                    icon={<XCircle aria-hidden="true" className="h-3.5 w-3.5" />}
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy}
                    onClick={() => void onApprove(item)}
                    icon={<Check aria-hidden="true" className="h-3.5 w-3.5" />}
                  >
                    Approve &amp; issue link
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
