import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { EmptyState } from '../common/States';
import { RiskBadge } from '../common/StatusBadge';
import type { ApprovalOut } from '../../types/approval';
import { useNow } from '../../hooks/useNow';
import { formatCountdown, formatDateTime, shortHash, truncate } from '../../utils/format';

interface PendingApprovalsPanelProps {
  canReview: boolean;
  approvals: ApprovalOut[];
  pendingCount: number;
}

export function PendingApprovalsPanel({
  canReview,
  approvals,
  pendingCount,
}: PendingApprovalsPanelProps) {
  const now = useNow(1000);

  return (
    <section
      aria-labelledby="pending-approvals-heading"
      className="glass-primary overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rule/75 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <ShieldCheck aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="flex items-center gap-2">
            <h2
              id="pending-approvals-heading"
              className="font-display text-[17px] font-semibold text-ink"
            >
              {canReview ? 'Approval queue' : 'Approval queue'}
            </h2>
            {canReview && pendingCount > 0 ? (
              <span className="num inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1.5 font-display text-[11px] font-bold text-white">
                {pendingCount}
              </span>
            ) : null}
          </div>
        </div>
        {canReview ? (
          <Link to="/approvals" className="link-accent inline-flex items-center gap-1 text-sm">
            Open queue
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>

      {!canReview ? (
        <div className="p-5">
          <EmptyState
            compact
            icon={ShieldCheck}
            title="Reviewer access required"
            description="Operators and administrators review pending approvals. You can follow the status of your own requests from the execution ledger — you will never be asked to approve your own action."
            action={
              <Link to="/executions?status=PENDING_APPROVAL" className="link-accent text-sm">
                View my pending executions
              </Link>
            }
          />
        </div>
      ) : approvals.length === 0 ? (
        <div className="p-5">
          <EmptyState
            compact
            icon={ShieldCheck}
            title="No pending approvals"
            description="You're all caught up! No sensitive actions from other users are waiting for review."
          />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-rule/70">
            {approvals.map((approval) => (
              <li key={approval.id}>
                <Link
                  to={`/approvals?approval=${approval.id}`}
                  className="block px-5 py-3.5 transition-colors hover:bg-paper-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[13px] font-semibold text-ink">
                      {approval.action_type}
                    </span>
                    <RiskBadge risk={approval.risk_level} />
                  </div>
                  <p className="mt-1 text-sm leading-snug text-ink-2">
                    {approval.target_resource ? (
                      <>
                        Target:{' '}
                        <span className="font-mono text-ink">{approval.target_resource}</span>
                      </>
                    ) : (
                      'No target specified'
                    )}
                  </p>
                  {approval.reason ? (
                    <p className="mt-1 text-[13px] leading-snug text-ink-2">
                      {truncate(approval.reason, 120)}
                    </p>
                  ) : null}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
                    <span>
                      By{' '}
                      <span className="font-mono text-ink-2">
                        {approval.requested_by_username ?? `#${approval.requested_by}`}
                      </span>
                    </span>
                    <span className="font-mono" title={formatDateTime(approval.expires_at)}>
                      expires in{' '}
                      <span className="num font-semibold text-accent">
                        {formatCountdown(approval.expires_at, now)}
                      </span>
                    </span>
                    <span className="hidden font-mono sm:inline">
                      hash {shortHash(approval.payload_hash, 8)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {pendingCount > approvals.length ? (
            <div className="border-t border-rule/70 bg-paper-3/40 px-5 py-2.5 text-[13px] text-ink-2">
              + {pendingCount - approvals.length} more waiting in the queue.
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
