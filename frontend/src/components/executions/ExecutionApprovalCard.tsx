import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '../common/Badge';
import { RiskBadge } from '../common/StatusBadge';
import { ApprovalStamp } from '../approvals/ApprovalStamp';
import type { ApprovalOut } from '../../types/approval';
import { formatCountdown, formatDateTimeFull, formatJson, shortHash } from '../../utils/format';

interface ExecutionApprovalCardProps {
  approval: ApprovalOut;
  currentUserId: number;
  currentRole: string | undefined;
  now: number;
}

/** Read-only approval summary shown inside the execution ledger. Decisions happen on the Approvals page. */
export function ExecutionApprovalCard({
  approval,
  currentUserId,
  currentRole,
  now,
}: ExecutionApprovalCardProps) {
  const isPending = approval.status === 'PENDING';
  const isOwnRequest = approval.requested_by === currentUserId;
  const canReview = currentRole === 'ADMIN' || currentRole === 'OPERATOR';
  const countdown = formatCountdown(approval.expires_at, now);

  return (
    <article
      className="glass-primary overflow-hidden"
      aria-label={`Approval ${approval.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule/75 bg-paper-3/45 px-5 py-3.5">
        <div>
          <p className="eyebrow mb-0.5">Approval #{approval.id}</p>
          <p className="break-all font-mono text-sm font-semibold text-ink">
            {approval.action_type}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RiskBadge risk={approval.risk_level} />
            {isOwnRequest ? <Badge tone="info">Your request</Badge> : null}
          </div>
        </div>
        <ApprovalStamp status={approval.status} />
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 px-4 py-3.5 text-sm sm:grid-cols-2">
        <div>
          <dt className="eyebrow mb-0.5">Target</dt>
          <dd className="break-all font-mono text-[12.5px] text-ink">
            {approval.target_resource ?? 'Not specified'}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Payload hash</dt>
          <dd className="break-all font-mono text-[12.5px] text-ink" title={approval.payload_hash}>
            {shortHash(approval.payload_hash, 28)}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Requested by</dt>
          <dd className="font-mono text-[12.5px] text-ink">
            {approval.requested_by_username ?? `user #${approval.requested_by}`}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Expires</dt>
          <dd className="font-mono text-[12.5px] text-ink">
            {formatDateTimeFull(approval.expires_at)}
            {isPending ? (
              <span
                className={`num ml-2 font-semibold ${countdown === 'expired' ? 'text-warn' : 'text-accent'}`}
              >
                {countdown === 'expired' ? '(expired)' : `(${countdown} left)`}
              </span>
            ) : null}
          </dd>
        </div>
        {approval.reason ? (
          <div className="sm:col-span-2">
            <dt className="eyebrow mb-0.5">Stated reason</dt>
            <dd className="whitespace-pre-wrap break-words text-ink-2">{approval.reason}</dd>
          </div>
        ) : null}
        {approval.reviewed_at || approval.reviewed_by_username ? (
          <div>
            <dt className="eyebrow mb-0.5">Reviewed by</dt>
            <dd className="text-ink">
              <span className="font-mono text-[12.5px]">
                {approval.reviewed_by_username ?? `user #${approval.reviewed_by}`}
              </span>
              {approval.reviewed_at ? (
                <span className="block font-mono text-[11.5px] text-ink-3">
                  {formatDateTimeFull(approval.reviewed_at)}
                </span>
              ) : null}
            </dd>
          </div>
        ) : null}
        {approval.executed_at ? (
          <div>
            <dt className="eyebrow mb-0.5">Executed at</dt>
            <dd className="font-mono text-[12.5px] text-ink">
              {formatDateTimeFull(approval.executed_at)}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="border-t border-rule/75 px-5 py-3">
        <details className="group">
          <summary className="cursor-pointer select-none font-display text-[13px] font-semibold text-ink-2 transition-colors hover:text-ink">
            Sealed payload (SHA-256 bound)
          </summary>
          <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-rule bg-paper-2/70 px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-ink whitespace-pre">
            {formatJson(approval.action_payload)}
          </pre>
        </details>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule/75 bg-paper-3/35 px-5 py-3 text-[12.5px]">
        {isPending ? (
          isOwnRequest ? (
            <span className="text-ink-2">
              You requested this action — another reviewer must decide it from the approvals queue.
            </span>
          ) : canReview ? (
            <Link
              to={`/approvals?approval=${approval.id}`}
              className="link-accent inline-flex items-center gap-1.5"
            >
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Open dossier and review in the approvals queue
            </Link>
          ) : (
            <span className="text-ink-2">
              Waiting for a reviewer to approve or reject this request.
            </span>
          )
        ) : (
          <span className="text-ink-3">
            Decision recorded. Approvals are decided once and cannot be reopened.
          </span>
        )}
      </div>
    </article>
  );
}
