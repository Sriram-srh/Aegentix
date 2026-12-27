import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Copy, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { CopyButton } from '../common/CopyButton';
import { RiskBadge, ApprovalStatusBadge, ExecutionStatusBadge } from '../common/StatusBadge';
import { ApprovalStamp } from './ApprovalStamp';
import type { ApprovalDecisionResponse, ApprovalOut } from '../../types/approval';
import type { BadgeTone } from '../../utils/labels';
import {
  formatCountdown,
  formatDateTime,
  formatDateTimeFull,
  formatDuration,
  formatJson,
  shortHash,
} from '../../utils/format';

export interface ApprovalDossierProps {
  approval: ApprovalOut;
  currentUserId: number;
  now: number;
  decisionOutcome?: ApprovalDecisionResponse | null;
  onApprove: () => void;
  onReject: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

interface FactProps {
  label: string;
  children: ReactNode;
  className?: string;
}

function Fact({ label, children, className = '' }: FactProps) {
  return (
    <div className={`glass-secondary rounded-2xl px-4 py-3 ${className}`}>
      <dt className="eyebrow mb-1">{label}</dt>
      <dd className="break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

const STATUS_EXPLANATION: Record<string, { tone: BadgeTone; body: string }> = {
  APPROVED: {
    tone: 'info',
    body: 'Approved. The backend revalidates authorization and executes the sealed action at most once, then records the result in the execution ledger.',
  },
  EXECUTED: {
    tone: 'ok',
    body: 'Approved and executed exactly once. The result is recorded in the execution ledger and the audit log.',
  },
  REJECTED: {
    tone: 'danger',
    body: 'Rejected. The action was never executed and the workflow was cancelled.',
  },
  EXPIRED: {
    tone: 'warn',
    body: 'Expired before a reviewer decided. The action was never executed and can no longer be approved.',
  },
  FAILED: {
    tone: 'critical',
    body: 'Approved, but execution failed during the backend’s revalidation or tool run. Inspect the execution ledger for details.',
  },
};

export function ApprovalDossier({
  approval,
  currentUserId,
  now,
  decisionOutcome = null,
  onApprove,
  onReject,
  onRefresh,
  refreshing = false,
}: ApprovalDossierProps) {
  const isPending = approval.status === 'PENDING';
  const countdown = formatCountdown(approval.expires_at, now);
  const expired = isPending && countdown === 'expired';
  const isOwnRequest = approval.requested_by === currentUserId;
  const explanation = STATUS_EXPLANATION[approval.status];
  const outcomeMatches =
    decisionOutcome !== null && decisionOutcome.approval.id === approval.id
      ? decisionOutcome
      : null;

  return (
    <article
      aria-labelledby="dossier-title"
      className="glass-primary overflow-hidden"
    >
      {/* Dossier header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/75 bg-paper-3/45 px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="eyebrow">Approval dossier</p>
          <span className="font-mono text-[12px] text-ink-2">
            Nº {String(approval.id).padStart(4, '0')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-3">
          <span className="font-mono">execution #{approval.execution_id}</span>
          <Link to={`/executions/${approval.execution_id}`} className="link-accent text-[12px]">
            Open execution
          </Link>
        </div>
      </div>

      <div className="p-4 sm:p-6">
        {/* Title row with stamp */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">Requested action</p>
            <h2
              id="dossier-title"
              className="break-all font-mono text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]"
            >
              {approval.action_type}
            </h2>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <RiskBadge risk={approval.risk_level} showLabel />
              <ApprovalStatusBadge status={approval.status} />
              {approval.status === 'EXECUTED' || approval.executed_at ? (
                <Badge tone="ok">
                  <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                  Executed once
                </Badge>
              ) : null}
            </div>
          </div>
          <ApprovalStamp
            status={approval.status}
            size="lg"
            className="mr-1 mt-1 shrink-0 animate-stamp-in"
          />
        </div>

        {/* Target */}
        <div className="mt-5 border-y border-rule py-3">
          <p className="eyebrow mb-1">Target resource</p>
          <p className="break-all font-mono text-sm text-ink">
            {approval.target_resource ??
              'Not specified — the sealed payload below is authoritative.'}
          </p>
        </div>

        {/* Reason */}
        {approval.reason ? (
          <div className="mt-5 border-l-2 border-accent pl-4">
            <p className="eyebrow mb-1">Stated reason</p>
            <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
              {approval.reason}
            </p>
          </div>
        ) : null}

        {/* Facts grid */}
        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Fact label="Requested by">
            <span className="font-mono">
              {approval.requested_by_username ?? `user #${approval.requested_by}`}
            </span>
            <span className="num ml-1.5 text-xs text-ink-3">#{approval.requested_by}</span>
            {isOwnRequest ? (
              <Badge tone="info" className="ml-2">
                You
              </Badge>
            ) : null}
          </Fact>
          <Fact label="Requested at">
            <span className="font-mono text-[12.5px]">
              {formatDateTimeFull(approval.created_at)}
            </span>
          </Fact>
          <Fact label="Expires at">
            <span className="font-mono text-[12.5px]">
              {formatDateTimeFull(approval.expires_at)}
            </span>
            <div
              className={`num mt-1 flex items-center gap-1.5 font-mono text-[12.5px] font-semibold ${
                isPending ? (expired ? 'text-warn' : 'text-accent') : 'text-ink-3'
              }`}
            >
              <Clock aria-hidden="true" className="h-3.5 w-3.5" />
              {isPending ? (
                expired ? (
                  'Expired — awaiting backend refresh'
                ) : (
                  <>Expires in {countdown}</>
                )
              ) : (
                'Closed'
              )}
            </div>
          </Fact>
          <Fact label="Reviewed by">
            {approval.reviewed_by !== null || approval.reviewed_by_username ? (
              <>
                <span className="font-mono">
                  {approval.reviewed_by_username ?? `user #${approval.reviewed_by}`}
                </span>
                {approval.reviewed_by !== null ? (
                  <span className="num ml-1.5 text-xs text-ink-3">#{approval.reviewed_by}</span>
                ) : null}
              </>
            ) : (
              <span className="text-ink-3">Awaiting review</span>
            )}
          </Fact>
          <Fact label="Reviewed at">
            {approval.reviewed_at ? (
              <span className="font-mono text-[12.5px]">
                {formatDateTimeFull(approval.reviewed_at)}
              </span>
            ) : (
              <span className="text-ink-3">—</span>
            )}
          </Fact>
          <Fact label="Executed at">
            {approval.executed_at ? (
              <>
                <span className="font-mono text-[12.5px]">
                  {formatDateTimeFull(approval.executed_at)}
                </span>
                {approval.reviewed_at ? (
                  <span className="num block text-[11.5px] text-ink-3">
                    {formatDuration(approval.reviewed_at, approval.executed_at)} after approval
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-ink-3">Not executed</span>
            )}
          </Fact>
        </dl>

        {/* Sealed payload */}
        <section aria-labelledby="sealed-payload-heading" className="mt-6">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="eyebrow mb-1">Binding</p>
              <h3 id="sealed-payload-heading" className="font-display text-base font-bold text-ink">
                Sealed action payload
              </h3>
            </div>
            <CopyButton value={approval.payload_hash} label="Copy hash" />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-rule bg-paper-2/70 px-3.5 py-2.5">
            <span className="eyebrow flex items-center gap-1.5">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
              SHA-256
            </span>
            <code className="break-all font-mono text-[12.5px] font-semibold text-ink">
              {approval.payload_hash}
            </code>
          </div>

          <div className="sealed-block mt-3">
            <div className="flex items-center justify-between gap-2 border-b border-rule bg-paper-2/80 px-3 py-1.5">
              <span className="eyebrow">Exact parameters · immutable</span>
              <CopyButton value={formatJson(approval.action_payload)} label="Copy payload" />
            </div>
            <pre
              tabIndex={0}
              aria-label="Sealed action payload JSON"
              className="max-h-72 overflow-auto px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-ink whitespace-pre"
            >
              {formatJson(approval.action_payload)}
            </pre>
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-[12.5px] leading-snug text-ink-3">
            <Copy aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The decision is bound to this exact payload through its SHA-256 hash. Any modification
            to the action invalidates the approval and is rejected by the backend.
          </p>
        </section>

        {/* Resolved status explanation */}
        {!isPending && explanation ? (
          <div
            className={`mt-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5 ${
              explanation.tone === 'ok'
                ? 'border-ok/45 bg-ok-soft/50'
                : explanation.tone === 'danger'
                  ? 'border-danger/45 bg-danger-soft/50'
                  : explanation.tone === 'warn'
                    ? 'border-warn/45 bg-warn-soft/50'
                    : explanation.tone === 'critical'
                      ? 'border-critical/45 bg-critical-soft/50'
                      : 'border-info/45 bg-info-soft/50'
            }`}
          >
            <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" />
            <p className="text-sm leading-relaxed text-ink">{explanation.body}</p>
          </div>
        ) : null}

        {outcomeMatches ? (
          <section
            aria-labelledby="decision-outcome-heading"
            className="glass-secondary mt-4 rounded-2xl p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="decision-outcome-heading" className="font-display text-sm font-bold text-ink">
                Decision outcome
              </h3>
              <ExecutionStatusBadge status={outcomeMatches.execution_status} />
            </div>
            {outcomeMatches.response ? (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-2">
                {outcomeMatches.response}
              </p>
            ) : (
              <p className="mt-2 text-sm text-ink-3">
                The execution produced no additional response text.
              </p>
            )}
            <Link
              to={`/executions/${outcomeMatches.execution_id}`}
              className="link-accent mt-3 inline-block text-sm"
            >
              Inspect tool trace in the execution ledger
            </Link>
          </section>
        ) : null}

        {/* Decision area */}
        {isPending ? (
          <section aria-label="Review decision" className="mt-6 border-t border-rule/80 pt-5">
            {expired ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/45 bg-warn-soft/65 px-4 py-3.5">
                <div className="flex items-start gap-2.5">
                  <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                  <div>
                    <p className="font-display text-sm font-bold text-ink">
                      This request has expired
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed text-ink-2">
                      The approval window has elapsed. Expired requests can never execute. Refresh
                      to update its recorded status.
                    </p>
                  </div>
                </div>
                {onRefresh ? (
                  <Button variant="secondary" size="sm" onClick={onRefresh} loading={refreshing}>
                    Refresh dossier
                  </Button>
                ) : null}
              </div>
            ) : isOwnRequest ? (
              <div className="flex items-start gap-3 rounded-2xl border border-info/45 bg-info-soft/55 px-4 py-3.5">
                <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-info" />
                <div>
                  <p className="font-display text-sm font-bold text-ink">
                    You requested this action — another reviewer must decide
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-2">
                    Self-approval is blocked by the backend. An operator or administrator other than
                    you must approve or reject this request before it expires. Track its progress
                    from the execution ledger.
                  </p>
                  <Link
                    to={`/executions/${approval.execution_id}`}
                    className="link-accent mt-2 inline-block text-sm"
                  >
                    Open execution #{approval.execution_id}
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-xl">
                    <p className="eyebrow mb-1">Your decision</p>
                    <p className="text-sm leading-relaxed text-ink-2">
                      Approving executes the sealed action{' '}
                      <span className="font-semibold text-ink">exactly once</span>. Rejecting
                      cancels it permanently. Either way your identity, decision and timestamp are
                      written to the append-only audit log.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      variant="danger"
                      onClick={onReject}
                      icon={<XCircle aria-hidden="true" className="h-4 w-4" />}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      onClick={onApprove}
                      icon={<ShieldCheck aria-hidden="true" className="h-4 w-4" />}
                    >
                      Approve &amp; execute
                    </Button>
                  </div>
                </div>
                <div className="mt-6 flex flex-wrap items-end justify-between gap-3 border-t border-dashed border-rule-strong pt-3">
                  <p className="font-mono text-[12px] text-ink-3">
                    Reviewer signature ·{' '}
                    <span className="text-ink-2">electronic, bound to user #{currentUserId}</span>
                  </p>
                  <p className="num font-mono text-[11.5px] text-ink-3">
                    Window closes {formatDateTime(approval.expires_at)} · {countdown} left
                  </p>
                </div>
              </>
            )}
          </section>
        ) : (
          <div className="mt-6 flex flex-wrap items-end justify-between gap-3 border-t border-dashed border-rule-strong pt-3">
            <p className="font-mono text-[12px] text-ink-3">
              Signed by{' '}
              <span className="text-ink-2">
                {approval.reviewed_by_username ??
                  (approval.reviewed_by ? `user #${approval.reviewed_by}` : '—')}
              </span>
              {approval.reviewed_at ? (
                <>
                  {' '}
                  · <span className="num">{formatDateTimeFull(approval.reviewed_at)}</span>
                </>
              ) : null}
            </p>
            <p className="font-mono text-[11.5px] text-ink-3">
              payload {shortHash(approval.payload_hash, 16)}
            </p>
          </div>
        )}
      </div>
    </article>
  );
}
