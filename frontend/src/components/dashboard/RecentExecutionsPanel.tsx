import { Link } from 'react-router-dom';
import { ArrowRight, History } from 'lucide-react';
import { EmptyState } from '../common/States';
import { ExecutionStatusBadge } from '../common/StatusBadge';
import type { ExecutionSummary } from '../../types/execution';
import { formatDateTime, truncate } from '../../utils/format';

export function RecentExecutionsPanel({ items }: { items: ExecutionSummary[] }) {
  return (
    <section aria-labelledby="recent-executions-heading" className="border border-rule bg-paper-2">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3.5 sm:px-5">
        <div>
          <p className="eyebrow mb-1">Ledger</p>
          <h2 id="recent-executions-heading" className="font-display text-base font-bold text-ink">
            Recent executions
          </h2>
        </div>
        <Link to="/executions" className="link-accent inline-flex items-center gap-1 text-sm">
          View all
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            compact
            icon={History}
            title="No executions yet"
            description="Ask the agent to search your records or explain how human approval works."
            action={
              <Link
                to="/agent"
                className="inline-flex items-center gap-1.5 border border-accent bg-accent px-3 py-1.5 font-display text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent/90"
              >
                Open Agent Chat
              </Link>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-rule">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={`/executions/${item.id}`}
                className="flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-paper-3/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
              >
                <div className="min-w-0">
                  <p className="text-sm leading-snug text-ink">{truncate(item.request, 110)}</p>
                  <p className="num mt-1 font-mono text-[11px] text-ink-3">
                    #{item.id} · {formatDateTime(item.started_at)}
                  </p>
                </div>
                <ExecutionStatusBadge status={item.execution_status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
