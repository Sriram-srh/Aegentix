import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatNumber } from '../../utils/format';

export interface Metric {
  label: string;
  value: number;
  hint?: string;
  icon: LucideIcon;
  to?: string;
  emphasis?: 'default' | 'accent' | 'danger' | 'ok';
}

const VALUE_TONES = {
  default: 'text-ink',
  accent: 'text-accent',
  danger: 'text-danger',
  ok: 'text-ok',
} as const;

function MetricTile({ metric }: { metric: Metric }) {
  const Icon = metric.icon;
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">{metric.label}</p>
        <Icon
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${metric.emphasis && metric.emphasis !== 'default' ? VALUE_TONES[metric.emphasis] : 'text-ink-3'}`}
        />
      </div>
      <p
        className={`num mt-2 font-display text-[32px] font-extrabold leading-none tracking-[-0.03em] ${VALUE_TONES[metric.emphasis ?? 'default']}`}
      >
        {formatNumber(metric.value)}
      </p>
      {metric.hint ? (
        <p className="mt-2 text-[12.5px] leading-snug text-ink-3">{metric.hint}</p>
      ) : null}
    </>
  );

  if (metric.to) {
    return (
      <Link
        to={metric.to}
        className="group block bg-paper-2 p-4 transition-colors duration-150 hover:bg-paper-3/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:p-5"
      >
        {body}
      </Link>
    );
  }
  return <div className="bg-paper-2 p-4 sm:p-5">{body}</div>;
}

/** Tabular ledger of headline counts. */
export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="grid grid-cols-2 gap-px border border-rule bg-rule lg:grid-cols-4">
      {metrics.map((metric) => (
        <MetricTile key={metric.label} metric={metric} />
      ))}
    </div>
  );
}
