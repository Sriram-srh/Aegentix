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
    <section aria-labelledby="pending-approvals-heading" className="border border-rule bg-paper-2">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3.5 sm:px-5">
        <div>
          <p className="eyebrow mb-1">Human in the loop</p>
          <h2 id="pending-approvals-heading" className="font-display text-base font-bold text-ink">
            {canReview ? 'Awaiting your review' : 'Approval queue'}
          </h2>
        </div>
        {canReview ? (
          <Link to="/approvals" className="link-accent inline-flex items-center gap-1 text-sm">
            Open queue
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>

      {!canReview ? (
        <div className="p-4 sm:p-5">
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
        <div className="p-4 sm:p-5">
          <EmptyState
            compact
            icon={ShieldCheck}
            title="Queue clear"
            description="No sensitive actions from other users are waiting for review."
          />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-rule">
            {approvals.map((approval) => (
              <li key={approval.id}>
                <Link
                  to={`/approvals?approval=${approval.id}`}
                  className="block px-4 py-3 transition-colors hover:bg-paper-3/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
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
            <div className="border-t border-rule bg-paper px-4 py-2.5 text-[13px] text-ink-2 sm:px-5">
              + {pendingCount - approvals.length} more waiting in the queue.
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
