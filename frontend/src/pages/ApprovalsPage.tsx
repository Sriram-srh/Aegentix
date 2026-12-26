import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSearch, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { approvalService } from '../services/approvals';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useNow } from '../hooks/useNow';
import { usePolling } from '../hooks/usePolling';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { ApprovalQueue } from '../components/approvals/ApprovalQueue';
import { ApprovalDossier } from '../components/approvals/ApprovalDossier';
import type { ApprovalDecisionResponse, ApprovalOut } from '../types/approval';
import { errorMessage, isApiError } from '../utils/errors';
import { pluralize, shortHash } from '../utils/format';

type DecisionKind = 'approve' | 'reject';
type LoadMode = 'initial' | 'manual' | 'silent';

function parseApprovalParam(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value > 0 ? value : null;
}

export function ApprovalsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUserId = user?.id ?? -1;

  const [queue, setQueue] = useState<ApprovalOut[] | null>(null);
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueRefreshing, setQueueRefreshing] = useState(false);
  const [queueError, setQueueError] = useState<unknown>(null);

  const [selectedId, setSelectedId] = useState<number | null>(() =>
    parseApprovalParam(searchParams.get('approval')),
  );
  const [detail, setDetail] = useState<ApprovalOut | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<unknown>(null);

  const [dialog, setDialog] = useState<DecisionKind | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionFailure, setDecisionFailure] = useState<string | null>(null);
  const [decisionOutcome, setDecisionOutcome] = useState<ApprovalDecisionResponse | null>(null);

  const now = useNow(1000);
  const queueSeq = useRef(0);
  const detailSeq = useRef(0);
  const queueRef = useRef<ApprovalOut[] | null>(null);
  const pollRef = useRef<{ selectedId: number | null; status: string | null }>({
    selectedId: null,
    status: null,
  });
  const expiryRefreshedFor = useRef<number | null>(null);
  const dossierRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    pollRef.current = { selectedId, status: detail?.status ?? null };
  }, [selectedId, detail]);

  const loadQueue = useCallback(async (mode: LoadMode) => {
    const seq = queueSeq.current + 1;
    queueSeq.current = seq;
    if (mode === 'initial') setQueueLoading(true);
    if (mode === 'manual') setQueueRefreshing(true);
    try {
      const page = await approvalService.listPending(1, 50);
      if (queueSeq.current !== seq) return;
      setQueue(page.items);
      setQueueTotal(page.total);
      setQueueError(null);
    } catch (err) {
      if (queueSeq.current !== seq) return;
      if (mode !== 'silent' || queueRef.current === null) setQueueError(err);
    } finally {
      if (queueSeq.current === seq) {
        if (mode === 'initial') setQueueLoading(false);
        if (mode === 'manual') setQueueRefreshing(false);
      }
    }
  }, []);

  const loadDetail = useCallback(async (id: number, silent = false) => {
    const seq = detailSeq.current + 1;
    detailSeq.current = seq;
    if (!silent) {
      setDetailLoading(true);
      setDetailError(null);
    }
    try {
      const approval = await approvalService.get(id);
      if (detailSeq.current !== seq) return;
      setDetail(approval);
      setDetailError(null);
    } catch (err) {
      if (detailSeq.current !== seq) return;
      setDetailError(err);
      if (!silent) setDetail(null);
    } finally {
      if (detailSeq.current === seq && !silent) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue('initial');
  }, [loadQueue]);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const selectApproval = useCallback(
    (id: number, fromQueue = false) => {
      setDecisionFailure(null);
      setDecisionOutcome(null);
      setDialog(null);
      setDecisionError(null);
      if (fromQueue) {
        setDetail(null);
        setDetailError(null);
      }
      setSelectedId(id);
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set('approval', String(id));
          return next;
        },
        { replace: true },
      );
      if (
        fromQueue &&
        typeof window !== 'undefined' &&
        window.matchMedia?.('(max-width: 1023px)').matches
      ) {
        window.setTimeout(() => {
          const node = dossierRef.current;
          if (node && typeof node.scrollIntoView === 'function') {
            node.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 60);
      }
    },
    [setSearchParams],
  );

  // Auto-select the first pending request when nothing is selected yet.
  useEffect(() => {
    if (selectedId !== null || !queue || queue.length === 0) return;
    if (detail !== null || detailError !== null) return;
    const first = queue[0];
    if (first) selectApproval(first.id);
  }, [queue, selectedId, detail, detailError, selectApproval]);

  // When the countdown hits zero on a pending dossier, ask the backend to expire it.
  useEffect(() => {
    if (!detail || detail.status !== 'PENDING') return;
    const expiry = Date.parse(detail.expires_at);
    if (!Number.isFinite(expiry)) return;
    if (now > expiry) {
      if (expiryRefreshedFor.current !== detail.id) {
        expiryRefreshedFor.current = detail.id;
        void loadDetail(detail.id, true);
        void loadQueue('silent');
      }
    } else if (expiryRefreshedFor.current === detail.id) {
      expiryRefreshedFor.current = null;
    }
  }, [now, detail, loadDetail, loadQueue]);

  // Light polling: queue every 15s; also refresh a pending dossier so decisions/expiry land.
  usePolling(
    () => {
      void loadQueue('silent');
      const current = pollRef.current;
      if (current.selectedId !== null && current.status === 'PENDING') {
        void loadDetail(current.selectedId, true);
      }
    },
    15000,
    true,
  );

  const refreshAll = useCallback(() => {
    void loadQueue('manual');
    const current = pollRef.current;
    if (current.selectedId !== null) void loadDetail(current.selectedId, true);
  }, [loadQueue, loadDetail]);

  const openDecision = (kind: DecisionKind) => {
    setDecisionError(null);
    setDecisionFailure(null);
    setDialog(kind);
  };

  const closeDecision = () => {
    if (deciding) return;
    setDialog(null);
    setDecisionError(null);
  };

  const submitDecision = async () => {
    if (!dialog || !detail || deciding) return;
    const kind = dialog;
    const id = detail.id;
    setDeciding(true);
    setDecisionError(null);
    try {
      const result =
        kind === 'approve' ? await approvalService.approve(id) : await approvalService.reject(id);
      setDetail(result.approval);
      setDecisionOutcome(result);
      setDialog(null);
      if (kind === 'approve') {
        if (result.approval.status === 'EXECUTED') {
          toast.success(
            'Action approved and executed',
            `${result.approval.action_type} ran exactly once. Execution status: ${result.execution_status}.`,
          );
        } else if (result.approval.status === 'FAILED' || result.execution_status === 'FAILED') {
          toast.warning(
            'Approved, but execution failed',
            'The failure is recorded in the execution ledger and the audit log.',
          );
        } else {
          toast.info('Decision recorded', `Approval status: ${result.approval.status}.`);
        }
      } else {
        toast.success(
          'Request rejected',
          'The action will never execute. The requester can see the rejection in their execution ledger.',
        );
      }
      void loadQueue('silent');
    } catch (err) {
      const message = errorMessage(err);
      setDecisionError(message);
      toast.error(kind === 'approve' ? 'Approval not recorded' : 'Rejection not recorded', message);
      // The server state moved on (expired, already decided, role changed, …): resync everything.
      void loadQueue('silent');
      void loadDetail(id, true);
      if (isApiError(err) && [403, 404, 409].includes(err.status)) {
        setDecisionFailure(message);
        setDialog(null);
      }
    } finally {
      setDeciding(false);
    }
  };

  const confirmOpen = dialog !== null && detail !== null;
  const isApprove = dialog === 'approve';
  const actionType = detail?.action_type ?? 'action';

  return (
    <div>
      <PageHeader
        eyebrow="Human in the loop"
        title="Pending Approvals"
        description="Sensitive actions pause here as sealed dossiers. Review the exact payload, target and hash before deciding — approval executes the action once, rejection cancels it forever. You never see your own requests in this queue."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={refreshAll}
            loading={queueRefreshing}
            icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          >
            Refresh queue
          </Button>
        }
        meta={
          queue ? (
            <p className="text-xs text-ink-3">
              <span className="num font-semibold text-ink">{queueTotal}</span>{' '}
              {queueTotal === 1 ? 'request' : 'requests'} awaiting review ·{' '}
              {pluralize(queue.length, 'request')} shown · auto-refresh 15s
            </p>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
        <ApprovalQueue
          items={queue}
          total={queueTotal}
          selectedId={selectedId}
          now={now}
          loading={queueLoading}
          refreshing={queueRefreshing}
          error={queueError}
          onSelect={(id) => selectApproval(id, true)}
          onRefresh={refreshAll}
          onRetry={() => void loadQueue('initial')}
        />

        <div ref={dossierRef} className="min-w-0 scroll-mt-20">
          {selectedId === null ? (
            <div className="border border-rule bg-paper-2 p-4 sm:p-5">
              <EmptyState
                icon={FileSearch}
                title="Select a request to open its dossier"
                description="Pick a pending request from the queue. You will see the requested action, target, stated reason, sealed payload and its SHA-256 hash before you decide."
              />
            </div>
          ) : detailLoading && !detail ? (
            <div className="border border-rule bg-paper-2 p-5">
              <LoadingState label={`Loading approval dossier #${selectedId}…`} rows={6} />
            </div>
          ) : detailError && !detail ? (
            <div className="border border-rule bg-paper-2 p-5">
              <ErrorState
                error={detailError}
                title="The approval dossier could not be loaded"
                onRetry={() => void loadDetail(selectedId)}
              />
            </div>
          ) : detail ? (
            <div className="space-y-4">
              {decisionFailure ? (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-3 border border-danger/50 bg-danger-soft/60 px-4 py-3"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                    />
                    <div>
                      <p className="font-display text-sm font-bold text-ink">
                        Decision was not recorded
                      </p>
                      <p className="mt-0.5 break-words text-sm leading-relaxed text-ink-2">
                        {decisionFailure}
                      </p>
                      <p className="mt-1 text-[12.5px] text-ink-3">
                        The dossier and queue were refreshed from the server.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDecisionFailure(null)}
                    aria-label="Dismiss decision error"
                    className="rounded-sm p-1 text-ink-3 transition-colors hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>
              ) : null}

              {detailError ? (
                <ErrorState
                  compact
                  error={detailError}
                  title="Could not refresh this dossier"
                  onRetry={() => void loadDetail(detail.id, false)}
                />
              ) : null}

              <ApprovalDossier
                approval={detail}
                currentUserId={currentUserId}
                now={now}
                decisionOutcome={decisionOutcome}
                onApprove={() => openDecision('approve')}
                onReject={() => openDecision('reject')}
                onRefresh={refreshAll}
                refreshing={queueRefreshing}
              />
            </div>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={isApprove ? `Approve ${actionType}?` : `Reject ${actionType}?`}
        description={
          isApprove
            ? 'Confirming executes the sealed action once, exactly as hashed.'
            : 'Confirming cancels the request permanently.'
        }
        confirmLabel={isApprove ? 'Approve & execute' : 'Reject request'}
        tone={isApprove ? 'primary' : 'danger'}
        busy={deciding}
        error={decisionError}
        onConfirm={() => void submitDecision()}
        onClose={closeDecision}
      >
        {detail ? (
          <div className="space-y-3 text-sm leading-relaxed">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border border-rule bg-paper px-3.5 py-3">
              <dt className="text-ink-3">Action</dt>
              <dd className="break-all font-mono font-semibold text-ink">{detail.action_type}</dd>
              <dt className="text-ink-3">Target</dt>
              <dd className="break-all font-mono text-[13px] text-ink">
                {detail.target_resource ?? 'Not specified'}
              </dd>
              <dt className="text-ink-3">Requested by</dt>
              <dd className="font-mono text-ink">
                {detail.requested_by_username ?? `user #${detail.requested_by}`}
              </dd>
              <dt className="text-ink-3">Payload hash</dt>
              <dd className="break-all font-mono text-[12.5px] text-ink">
                {shortHash(detail.payload_hash, 20)}
              </dd>
            </dl>

            {isApprove ? (
              <>
                <p className="border-l-2 border-accent pl-3 font-display text-sm font-bold text-ink">
                  Approving executes this action exactly once.
                </p>
                <p className="text-ink-2">
                  The backend revalidates your permission, the approval and the payload hash, then
                  runs <span className="font-mono text-[13px] text-ink">{detail.action_type}</span>.
                  A second decision will be rejected. This cannot be undone.
                </p>
              </>
            ) : (
              <>
                <p className="border-l-2 border-danger pl-3 font-display text-sm font-bold text-ink">
                  The action will never execute.
                </p>
                <p className="text-ink-2">
                  The workflow is cancelled and{' '}
                  <span className="font-mono text-[13px] text-ink">{detail.action_type}</span> will
                  not run. The requester sees the rejection in their execution ledger. This cannot
                  be undone.
                </p>
              </>
            )}
            <p className="text-[12.5px] text-ink-3">
              Your identity, the decision and a UTC timestamp are written to the append-only audit
              log.
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
