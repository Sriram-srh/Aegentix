import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldAlert,
  Wrench,
  XCircle,
} from 'lucide-react';
import { dashboardService } from '../services/dashboard';
import { useAuth } from '../hooks/useAuth';
import { usePolling } from '../hooks/usePolling';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { RoleBadge } from '../components/common/StatusBadge';
import { MetricGrid, type Metric } from '../components/dashboard/MetricGrid';
import { RecentExecutionsPanel } from '../components/dashboard/RecentExecutionsPanel';
import { PendingApprovalsPanel } from '../components/dashboard/PendingApprovalsPanel';
import { CapabilityPanel } from '../components/dashboard/CapabilityPanel';
import type { DashboardSummary } from '../types/dashboard';
import { errorMessage } from '../utils/errors';
import { formatDateTime } from '../utils/format';

export function DashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const hasDataRef = useRef(false);
  const requestSeq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'manual' | 'silent') => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setRefreshing(true);
    try {
      const data = await dashboardService.summary();
      if (requestSeq.current !== seq) return;
      setSummary(data);
      hasDataRef.current = true;
      setError(null);
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      if (requestSeq.current !== seq) return;
      if (mode !== 'silent' || !hasDataRef.current) setError(err);
    } finally {
      if (requestSeq.current === seq) {
        if (mode === 'initial') setLoading(false);
        if (mode === 'manual') setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load('initial');
  }, [load]);

  usePolling(() => load('silent'), 20000, summary !== null);

  const metrics: Metric[] = summary
    ? [
        {
          label: 'My executions',
          value: summary.my_executions_total,
          hint: 'Requests you have submitted to the agent',
          icon: Activity,
        },
        {
          label: 'Completed',
          value: summary.my_executions_completed,
          hint: 'Executed and returned a final response',
          icon: CheckCircle2,
          emphasis: 'ok',
        },
        {
          label: 'Awaiting approval',
          value: summary.my_executions_pending_approval,
          hint: 'Parked for a human reviewer',
          icon: Clock,
          emphasis: summary.my_executions_pending_approval > 0 ? 'accent' : 'default',
          to: '/executions?status=PENDING_APPROVAL',
        },
        {
          label: 'Blocked or failed',
          value: summary.my_executions_blocked_or_failed,
          hint: 'Stopped by guardrails or errors',
          icon: ShieldAlert,
          emphasis: summary.my_executions_blocked_or_failed > 0 ? 'danger' : 'default',
        },
        {
          label: 'Rejected',
          value: summary.my_executions_rejected,
          hint: 'Declined by a reviewer',
          icon: XCircle,
        },
        {
          label: 'Expired',
          value: summary.my_executions_expired,
          hint: 'Approval window elapsed',
          icon: Clock,
        },
        {
          label: 'My records',
          value: summary.my_records_count,
          hint: 'Active records you own',
          icon: FileText,
        },
        {
          label: 'Knowledge articles',
          value: summary.knowledge_articles_count,
          hint: 'Shared, read-only reference articles',
          icon: BookOpen,
        },
      ]
    : [];

  return (
    <div>
      <PageHeader
        eyebrow="Operations overview"
        title="Dashboard"
        description={
          <>
            Signed in as <span className="font-semibold text-ink">{user?.username}</span>. Every
            count below is scoped to what your account may see.
          </>
        }
        actions={
          <>
            {user ? <RoleBadge role={user.role} /> : null}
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
              Last refreshed <span className="font-mono">{formatDateTime(updatedAt)}</span> ·
              auto-refreshes every 20s
            </p>
          ) : undefined
        }
      />

      {loading && !summary ? (
        <div className="space-y-6">
          <LoadingState label="Loading your operations summary…" rows={4} />
          <LoadingState label="Loading recent activity…" rows={3} />
        </div>
      ) : error && !summary ? (
        <ErrorState
          error={error}
          title="Dashboard could not be loaded"
          onRetry={() => void load('initial')}
        />
      ) : !summary ? (
        <EmptyState
          icon={Activity}
          title="Nothing to summarize yet"
          description="Your operations summary will appear here once the backend responds."
          action={
            <Button variant="primary" onClick={() => void load('initial')}>
              Load dashboard
            </Button>
          }
        />
      ) : (
        <div className="space-y-6 sm:space-y-8">
          {error ? (
            <ErrorState
              compact
              error={error}
              title="Could not refresh the dashboard"
              onRetry={() => void load('manual')}
            />
          ) : null}

          <section aria-label="Key metrics">
            <MetricGrid metrics={metrics} />
          </section>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <RecentExecutionsPanel items={summary.recent_executions} />
            <PendingApprovalsPanel
              canReview={summary.can_review_approvals}
              approvals={summary.recent_pending_approvals}
              pendingCount={summary.pending_approvals_for_me}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <CapabilityPanel summary={summary} />
            <section
              aria-labelledby="quick-actions-heading"
              className="border border-rule bg-paper-2"
            >
              <div className="border-b border-rule px-4 py-3.5 sm:px-5">
                <p className="eyebrow mb-1">Shortcuts</p>
                <h2
                  id="quick-actions-heading"
                  className="font-display text-base font-bold text-ink"
                >
                  Where to go next
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-px bg-rule sm:grid-cols-2">
                <Link
                  to="/agent"
                  className="group bg-paper-2 px-4 py-3.5 transition-colors hover:bg-paper-3/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
                >
                  <p className="font-display text-sm font-semibold text-ink">Ask the agent</p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">
                    Search records and knowledge, create or update notes, request deletions.
                  </p>
                </Link>
                <Link
                  to="/executions"
                  className="group bg-paper-2 px-4 py-3.5 transition-colors hover:bg-paper-3/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
                >
                  <p className="font-display text-sm font-semibold text-ink">
                    Review execution history
                  </p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">
                    Trace requests, policy outcomes, tool calls and approvals.
                  </p>
                </Link>
                <Link
                  to="/tools"
                  className="group bg-paper-2 px-4 py-3.5 transition-colors hover:bg-paper-3/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
                >
                  <p className="font-display text-sm font-semibold text-ink">
                    {summary.tools_enabled} of {summary.tools_total} tools enabled
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[12.5px] leading-snug text-ink-2">
                    <Wrench aria-hidden="true" className="h-3.5 w-3.5" />
                    Inspect the registry and risk levels.
                  </p>
                </Link>
                <Link
                  to="/settings"
                  className="group bg-paper-2 px-4 py-3.5 transition-colors hover:bg-paper-3/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
                >
                  <p className="font-display text-sm font-semibold text-ink">Platform settings</p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">
                    Read non-secret limits: approvals, rate limits and agent bounds.
                  </p>
                </Link>
              </div>
            </section>
          </div>

          {error ? <p className="sr-only">{errorMessage(error)}</p> : null}
        </div>
      )}
    </div>
  );
}
