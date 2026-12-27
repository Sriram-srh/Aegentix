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

const ICON_BG = {
  default: 'bg-info-soft text-info',
  accent: 'bg-accent-soft text-accent',
  danger: 'bg-danger-soft text-danger',
  ok: 'bg-ok-soft text-ok',
} as const;

const SPARK_COLOR = {
  default: '#4389D7',
  accent: '#F4510B',
  danger: '#DC4545',
  ok: '#16A36A',
} as const;

function MetricTile({ metric }: { metric: Metric }) {
  const Icon = metric.icon;
  const tone = metric.emphasis ?? 'default';
  const stroke = SPARK_COLOR[tone];

  const body = (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${ICON_BG[tone]}`}
          >
            <Icon aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <p className="font-display text-[13px] font-medium text-ink-2">{metric.label}</p>
            <p
              className={`num mt-0.5 font-display text-[28px] font-bold leading-none tracking-[-0.03em] ${VALUE_TONES[tone]}`}
            >
              {formatNumber(metric.value)}
            </p>
          </div>
        </div>
        <svg
          aria-hidden="true"
          viewBox="0 0 64 24"
          className="mt-2 h-6 w-16 shrink-0 opacity-75"
          fill="none"
        >
          <path
            d="M2 20 C14 18, 20 12, 30 14 C40 16, 48 6, 62 4"
            stroke={stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {metric.hint ? (
        <p className="mt-3 text-[12px] leading-snug text-ink-3">{metric.hint}</p>
      ) : null}
    </div>
  );

  if (metric.to) {
    return (
      <Link
        to={metric.to}
        className="glass-primary group block p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-5"
      >
        {body}
      </Link>
    );
  }
  return <div className="glass-primary p-4 sm:p-5">{body}</div>;
}

/** Responsive grid of glassmorphic KPI metric cards. */
export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map((metric) => (
        <MetricTile key={metric.label} metric={metric} />
      ))}
    </div>
  );
}
