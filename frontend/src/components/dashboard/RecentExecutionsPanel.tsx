import { Link } from 'react-router-dom';
import { ArrowRight, History, Layers } from 'lucide-react';
import { EmptyState } from '../common/States';
import { ExecutionStatusBadge } from '../common/StatusBadge';
import type { ExecutionSummary } from '../../types/execution';
import { formatDateTime, truncate } from '../../utils/format';

export function RecentExecutionsPanel({ items }: { items: ExecutionSummary[] }) {
  return (
    <section
      aria-labelledby="recent-executions-heading"
      className="glass-primary overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rule/75 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Layers aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2
              id="recent-executions-heading"
              className="font-display text-[17px] font-semibold text-ink"
            >
              Recent executions
            </h2>
          </div>
        </div>
        <Link to="/executions" className="link-accent inline-flex items-center gap-1 text-sm">
          View all
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            compact
            icon={History}
            title="No executions yet"
            description="Ask the agent to search your records or explain how human approval works."
            action={
              <Link
                to="/agent"
                className="btn-orange-gradient inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-display text-[13px] font-semibold transition-all"
              >
                Open Agent Chat
              </Link>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-rule/70">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={`/executions/${item.id}`}
                className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-paper-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {truncate(item.request, 110)}
                  </p>
                  <p className="num mt-0.5 font-mono text-[11.5px] text-ink-3">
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
