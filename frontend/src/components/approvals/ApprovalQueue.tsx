import { Clock, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '../common/Button';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { RiskBadge } from '../common/StatusBadge';
import type { ApprovalOut } from '../../types/approval';
import { formatCountdown, truncate } from '../../utils/format';

export interface ApprovalQueueProps {
  items: ApprovalOut[] | null;
  total: number;
  selectedId: number | null;
  now: number;
  loading: boolean;
  refreshing: boolean;
  error: unknown;
  onSelect: (id: number) => void;
  onRefresh: () => void;
  onRetry: () => void;
}

export function ApprovalQueue({
  items,
  total,
  selectedId,
  now,
  loading,
  refreshing,
  error,
  onSelect,
  onRefresh,
  onRetry,
}: ApprovalQueueProps) {
  return (
    <section aria-labelledby="approval-queue-heading" className="glass-primary overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-rule/75 px-5 py-4">
        <div>
          <p className="eyebrow mb-1">Queue</p>
          <h2 id="approval-queue-heading" className="font-display text-base font-bold text-ink">
            Pending review{' '}
            {items ? (
              <span className="num font-mono text-[13px] font-medium text-ink-3">({total})</span>
            ) : null}
          </h2>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          loading={refreshing}
          icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          aria-label="Refresh pending approvals"
        >
          Refresh
        </Button>
      </div>

      {loading && !items ? (
        <div className="p-4">
          <LoadingState label="Loading pending approvals…" rows={4} />
        </div>
      ) : error && !items ? (
        <div className="p-4">
          <ErrorState error={error} title="Queue could not be loaded" onRetry={onRetry} compact />
        </div>
      ) : items && items.length === 0 ? (
        <div className="p-4">
          <EmptyState
            compact
            icon={ShieldCheck}
            title="Queue clear"
            description="No approval requests from other users are waiting for review. Requests you submitted yourself never appear here."
          />
        </div>
      ) : items ? (
        <>
          {error ? (
            <div className="border-b border-rule p-3">
              <ErrorState
                error={error}
                title="Could not refresh the queue"
                onRetry={onRefresh}
                compact
              />
            </div>
          ) : null}
          <ul className="divide-y divide-rule/70" aria-label="Pending approval requests">
            {items.map((item) => {
              const selected = item.id === selectedId;
              const countdown = formatCountdown(item.expires_at, now);
              const urgent = countdown !== 'expired' && /^\d+s$/.test(countdown);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={selected ? 'true' : undefined}
                    data-testid={`approval-queue-item-${item.id}`}
                    className={[
                      'relative block w-full px-5 py-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                      selected
                        ? 'bg-gradient-to-r from-[#FF853D]/15 to-transparent before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full before:bg-accent'
                        : 'hover:bg-paper-2/60',
                    ].join(' ')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[13.5px] font-semibold text-ink">
                        {item.action_type}
                      </span>
                      <RiskBadge risk={item.risk_level} />
                    </div>
                    <p className="mt-1 truncate text-[13px] text-ink-2">
                      {item.target_resource ? (
                        <>
                          Target{' '}
                          <span className="font-mono text-ink">
                            {truncate(item.target_resource, 34)}
                          </span>
                        </>
                      ) : (
                        'No target specified'
                      )}
                    </p>
                    {item.reason ? (
                      <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink-3">
                        {item.reason}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] text-ink-3">
                      <span>
                        by{' '}
                        <span className="font-mono text-ink-2">
                          {item.requested_by_username ?? `user #${item.requested_by}`}
                        </span>
                      </span>
                      <span
                        className={`num inline-flex items-center gap-1 font-mono ${
                          countdown === 'expired'
                            ? 'text-warn'
                            : urgent || selected
                              ? 'font-semibold text-accent'
                              : 'text-ink-2'
                        }`}
                      >
                        <Clock aria-hidden="true" className="h-3 w-3" />
                        {countdown === 'expired' ? 'expired' : `${countdown} left`}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-rule px-4 py-2.5 text-[12px] text-ink-3">
            Ordered by soonest expiry. Refreshes every 15 seconds while this tab is visible.
          </p>
        </>
      ) : null}
    </section>
  );
}
