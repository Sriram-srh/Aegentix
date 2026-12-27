import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MessageSquare,
  RefreshCw,
  Settings,
  ShieldAlert,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';
import { dashboardService } from '../services/dashboard';
import { useAuth } from '../hooks/useAuth';
import { usePolling } from '../hooks/usePolling';
import { Button } from '../components/common/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { RoleBadge } from '../components/common/StatusBadge';
import { AiShieldIllustration } from '../components/common/AiShieldIllustration';
import { MetricGrid, type Metric } from '../components/dashboard/MetricGrid';
import { RecentExecutionsPanel } from '../components/dashboard/RecentExecutionsPanel';
import { PendingApprovalsPanel } from '../components/dashboard/PendingApprovalsPanel';
import { CapabilityPanel } from '../components/dashboard/CapabilityPanel';
import { PasswordResetRequestsPanel } from '../components/dashboard/PasswordResetRequestsPanel';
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
    <div className="space-y-6">
      {/* Hero Welcome Banner */}
      <section className="glass-primary relative overflow-hidden rounded-[24px] p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-gradient-to-br from-[#FF853D]/25 via-[#F4510B]/15 to-transparent blur-2xl"
        />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-sm font-medium text-ink-2">
                Welcome back, <span className="font-semibold text-ink">{user?.username}</span>
              </p>
              {user ? <RoleBadge role={user.role} /> : null}
            </div>
            <h1 className="mt-2 font-display text-[28px] font-bold leading-[1.12] tracking-[-0.025em] text-ink sm:text-[34px]">
              The AI proposes.
              <br />
              <span className="text-accent">The policy engine</span> authorizes.
            </h1>
            <p className="mt-2 text-sm text-ink-2">
              Humans approve. Secure actions at scale.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 lg:flex-col lg:items-end">
            <div className="flex items-center gap-2.5">
              {updatedAt ? (
                <span className="glass-secondary inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-ink-2">
                  <span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />
                  Last updated <span className="font-mono">{formatDateTime(updatedAt)}</span>
                </span>
              ) : null}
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
            <AiShieldIllustration compact className="hidden lg:flex" />
          </div>
        </div>
      </section>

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
        <div className="space-y-6">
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

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <RecentExecutionsPanel items={summary.recent_executions} />
            <PendingApprovalsPanel
              canReview={summary.can_review_approvals}
              approvals={summary.recent_pending_approvals}
              pendingCount={summary.pending_approvals_for_me}
            />
          </div>

          {summary.can_manage_users ? <PasswordResetRequestsPanel /> : null}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <CapabilityPanel summary={summary} />

            {/* Quick Actions */}
            <section
              aria-labelledby="quick-actions-heading"
              className="glass-primary overflow-hidden"
            >
              <div className="flex items-center gap-2.5 border-b border-rule/75 px-5 py-4">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Zap aria-hidden="true" className="h-4 w-4" />
                </span>
                <h2
                  id="quick-actions-heading"
                  className="font-display text-[17px] font-semibold text-ink"
                >
                  Quick actions
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4 xl:grid-cols-2">
                <Link
                  to="/agent"
                  className="glass-secondary group flex flex-col items-center justify-center rounded-2xl p-4 text-center transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent transition-transform group-hover:scale-105">
                    <MessageSquare aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <p className="mt-2.5 font-display text-[13.5px] font-semibold text-ink">
                    Chat with Agent
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-ink-3">Ask &amp; propose</p>
                </Link>

                <Link
                  to="/tools"
                  className="glass-secondary group flex flex-col items-center justify-center rounded-2xl p-4 text-center transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-info-soft text-info transition-transform group-hover:scale-105">
                    <Wrench aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <p className="mt-2.5 font-display text-[13.5px] font-semibold text-ink">
                    Tools ({summary.tools_enabled}/{summary.tools_total})
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-ink-3">Inspect registry</p>
                </Link>

                <Link
                  to="/executions"
                  className="glass-secondary group flex flex-col items-center justify-center rounded-2xl p-4 text-center transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-warn-soft text-warn transition-transform group-hover:scale-105">
                    <History aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <p className="mt-2.5 font-display text-[13.5px] font-semibold text-ink">
                    Review execution history
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-ink-3">Trace requests &amp; tools</p>
                </Link>

                <Link
                  to="/settings"
                  className="glass-secondary group flex flex-col items-center justify-center rounded-2xl p-4 text-center transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-ok-soft text-ok transition-transform group-hover:scale-105">
                    <Settings aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <p className="mt-2.5 font-display text-[13.5px] font-semibold text-ink">
                    Settings
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-ink-3">Runtime limits</p>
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
