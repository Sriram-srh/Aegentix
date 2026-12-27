import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  FileText,
  MessageSquare,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { executionService } from '../services/executions';
import { useAuth } from '../hooks/useAuth';
import { useNow } from '../hooks/useNow';
import { usePolling } from '../hooks/usePolling';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { Panel, PanelHeader } from '../components/common/Panel';
import { ErrorState, LoadingState, EmptyState } from '../components/common/States';
import { ExecutionStatusBadge } from '../components/common/StatusBadge';
import { ToolTraceList } from '../components/executions/ToolTrace';
import { ExecutionApprovalCard } from '../components/executions/ExecutionApprovalCard';
import type { ExecutionDetail } from '../types/execution';
import { formatDateTimeFull, formatDuration, pluralize } from '../utils/format';
import { canReadAudit } from '../utils/roles';

function parseId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value > 0 ? value : null;
}

export function ExecutionDetailPage() {
  const { executionId } = useParams<{ executionId: string }>();
  const id = parseId(executionId);
  const { user } = useAuth();
  const now = useNow(1000);

  const [detail, setDetail] = useState<ExecutionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const seqRef = useRef(0);
  const hasDataRef = useRef(false);

  const load = useCallback(
    async (mode: 'initial' | 'manual' | 'silent') => {
      if (id === null) return;
      const seq = seqRef.current + 1;
      seqRef.current = seq;
      if (mode === 'initial') setLoading(true);
      if (mode === 'manual') setRefreshing(true);
      try {
        const result = await executionService.get(id);
        if (seqRef.current !== seq) return;
        setDetail(result);
        hasDataRef.current = true;
        setError(null);
        setUpdatedAt(new Date().toISOString());
      } catch (err) {
        if (seqRef.current !== seq) return;
        if (mode !== 'silent' || !hasDataRef.current) setError(err);
      } finally {
        if (seqRef.current === seq) {
          if (mode === 'initial') setLoading(false);
          if (mode === 'manual') setRefreshing(false);
        }
      }
    },
    [id],
  );

  useEffect(() => {
    hasDataRef.current = false;
    setDetail(null);
    setError(null);
    setUpdatedAt(null);
    if (id !== null) void load('initial');
    else setLoading(false);
  }, [id, load]);

  const isActive =
    detail?.execution_status === 'PENDING_APPROVAL' || detail?.execution_status === 'RUNNING';
  usePolling(() => load('silent'), 8000, isActive && id !== null);

  if (id === null) {
    return (
      <div>
        <PageHeader eyebrow="Execution ledger" title="Execution not found" />
        <EmptyState
          icon={FileText}
          title="That execution ID is not valid"
          description="Execution IDs are positive numbers, for example #42."
          action={
            <Link to="/executions" className="link-accent text-sm">
              Back to execution history
            </Link>
          }
        />
      </div>
    );
  }

  const pendingApproval = detail?.approvals.find((approval) => approval.status === 'PENDING');
  const isReviewer = user?.role === 'ADMIN' || user?.role === 'OPERATOR';
  const ownRequest = pendingApproval ? pendingApproval.requested_by === user?.id : false;

  return (
    <div>
      <PageHeader
        eyebrow="Execution ledger"
        title={`Execution #${id}`}
        description={
          detail ? (
            <span className="line-clamp-2">
              Requested by you on{' '}
              <span className="font-mono text-[13px] text-ink">
                {formatDateTimeFull(detail.started_at)}
              </span>
            </span>
          ) : (
            'Full trace of one agent request: policy outcome, response, tool calls and approvals.'
          )
        }
        actions={
          <>
            <Link
              to="/executions"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/75 bg-paper-2/75 px-3 font-display text-[13px] font-semibold text-ink shadow-glass-sm backdrop-blur-md transition-colors hover:border-rule-strong hover:bg-paper-2 dark:border-white/15"
            >
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              All executions
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load('manual')}
              loading={refreshing}
              icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </>
        }
        meta={
          updatedAt ? (
            <p className="text-xs text-ink-3">
              Last refreshed <span className="font-mono">{formatDateTimeFull(updatedAt)}</span>
              {isActive ? ' · auto-refreshes every 8s while this execution is open' : ''}
            </p>
          ) : undefined
        }
      />

      {loading && !detail ? (
        <div className="glass-primary p-5">
          <LoadingState label={`Loading execution #${id}…`} rows={6} />
        </div>
      ) : error && !detail ? (
        <div className="space-y-4">
          <ErrorState
            error={error}
            title="This execution could not be loaded"
            onRetry={() => void load('initial')}
          />
          <Link to="/executions" className="link-accent inline-flex items-center gap-1.5 text-sm">
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            Back to execution history
          </Link>
        </div>
      ) : detail ? (
        <div className="space-y-6">
          {error ? (
            <ErrorState
              compact
              error={error}
              title="Could not refresh this execution"
              onRetry={() => void load('manual')}
            />
          ) : null}

          {/* Status strip */}
          <section
            aria-label="Execution status"
            className="glass-primary flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <ExecutionStatusBadge status={detail.execution_status} />
              {detail.error_code ? (
                <code className="border border-danger/40 bg-danger-soft/50 px-1.5 py-0.5 font-mono text-[11.5px] text-danger">
                  {detail.error_code}
                </code>
              ) : null}
              {isActive ? (
                <span
                  className="inline-flex items-center gap-1.5 text-[12.5px] text-accent"
                  role="status"
                >
                  <Clock aria-hidden="true" className="h-3.5 w-3.5 animate-pulse-soft" />
                  {detail.execution_status === 'PENDING_APPROVAL'
                    ? 'Parked — waiting for human review'
                    : 'Running…'}
                </span>
              ) : null}
            </div>
            <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px]">
              <div className="flex items-center gap-1.5">
                <dt className="text-ink-3">Session</dt>
                <dd>
                  <Link
                    to={`/agent?session=${detail.session_id}`}
                    className="link-accent font-mono"
                  >
                    #{detail.session_id}
                  </Link>
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-ink-3">Started</dt>
                <dd className="font-mono text-ink-2">{formatDateTimeFull(detail.started_at)}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-ink-3">Completed</dt>
                <dd className="font-mono text-ink-2">
                  {detail.completed_at ? formatDateTimeFull(detail.completed_at) : '—'}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-ink-3">Duration</dt>
                <dd className="font-mono text-ink-2">
                  {detail.completed_at
                    ? formatDuration(detail.started_at, detail.completed_at)
                    : isActive && detail.execution_status === 'PENDING_APPROVAL'
                      ? `waiting ${formatDuration(detail.started_at, new Date(now).toISOString())}`
                      : '—'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Request and response */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel>
              <PanelHeader
                eyebrow="Input"
                title="User request"
                actions={<MessageSquare aria-hidden="true" className="h-4 w-4 text-ink-3" />}
              />
              <div className="px-4 py-4 sm:px-5">
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
                  {detail.request}
                </p>
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                eyebrow="Output"
                title="Agent response"
                actions={<ShieldCheck aria-hidden="true" className="h-4 w-4 text-ink-3" />}
              />
              <div className="px-4 py-4 sm:px-5">
                {detail.response ? (
                  <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
                    {detail.response}
                  </p>
                ) : detail.execution_status === 'PENDING_APPROVAL' ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-accent/40 bg-accent-soft/60 px-4 py-3.5 text-sm leading-relaxed text-ink">
                    <ShieldAlert
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                    />
                    <div>
                      <p className="font-display font-bold">Paused for human approval</p>
                      <p className="mt-1 text-ink-2">
                        The agent proposed a sensitive action and stopped before executing it.
                        Nothing runs until an authorized reviewer decides.
                        {pendingApproval ? (
                          <>
                            {' '}
                            Review{' '}
                            <Link
                              to={
                                isReviewer && !ownRequest
                                  ? `/approvals?approval=${pendingApproval.id}`
                                  : '/approvals'
                              }
                              className="link-accent"
                            >
                              approval #{pendingApproval.id}
                            </Link>
                            .
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm leading-relaxed text-ink-3">
                    No final response was recorded for this execution. Check the status and tool
                    trace below for the reason.
                  </p>
                )}
              </div>
            </Panel>
          </div>

          {/* Approvals */}
          {detail.approvals.length > 0 ? (
            <section aria-labelledby="execution-approvals-heading">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="eyebrow mb-1">Human in the loop</p>
                  <h2
                    id="execution-approvals-heading"
                    className="font-display text-lg font-bold text-ink"
                  >
                    Approvals{' '}
                    <span className="num font-mono text-[13px] font-medium text-ink-3">
                      ({detail.approvals.length})
                    </span>
                  </h2>
                </div>
                {isReviewer && pendingApproval && !ownRequest ? (
                  <Link
                    to={`/approvals?approval=${pendingApproval.id}`}
                    className="link-accent text-sm"
                  >
                    Open in approvals queue
                  </Link>
                ) : null}
              </div>
              <div className="space-y-4">
                {detail.approvals.map((approval) => (
                  <ExecutionApprovalCard
                    key={approval.id}
                    approval={approval}
                    currentUserId={user?.id ?? -1}
                    currentRole={user?.role}
                    now={now}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {/* Tool trace */}
          <section aria-labelledby="tool-trace-heading">
            <div className="mb-3">
              <p className="eyebrow mb-1">Trace</p>
              <h2 id="tool-trace-heading" className="font-display text-lg font-bold text-ink">
                Tool executions{' '}
                <span className="num font-mono text-[13px] font-medium text-ink-3">
                  ({pluralize(detail.tool_executions.length, 'call')})
                </span>
              </h2>
            </div>
            <ToolTraceList
              tools={detail.tool_executions}
              emptyTitle="No tools were invoked"
              emptyDescription="Policy may have blocked, failed or paused the request before any tool ran. The status and response above explain the outcome."
            />
          </section>

          {canReadAudit(user?.role) ? (
            <div className="flex justify-end">
              <Link
                to={`/audit?execution_id=${detail.id}`}
                className="link-quiet inline-flex items-center gap-1.5 text-sm"
              >
                <ScrollText aria-hidden="true" className="h-3.5 w-3.5" />
                View audit trail for execution #{detail.id}
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
