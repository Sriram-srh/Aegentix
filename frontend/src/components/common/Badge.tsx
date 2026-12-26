import type { ReactNode } from 'react';
import type { BadgeTone } from '../../utils/labels';

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-rule-strong bg-paper-3 text-ink-2',
  accent: 'border-accent/50 bg-accent-soft text-accent',
  ok: 'border-ok/45 bg-ok-soft text-ok',
  warn: 'border-warn/45 bg-warn-soft text-warn',
  danger: 'border-danger/45 bg-danger-soft text-danger',
  critical: 'border-critical/45 bg-critical-soft text-critical',
  info: 'border-info/45 bg-info-soft text-info',
};

const DOTS: Record<BadgeTone, string> = {
  neutral: 'bg-ink-3',
  accent: 'bg-accent',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  critical: 'bg-critical',
  info: 'bg-info',
};

export function Badge({ tone = 'neutral', children, dot = false, className = '' }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 whitespace-nowrap border px-2 py-0.5 font-display text-[11px] font-semibold uppercase leading-5 tracking-[0.08em]',
        TONES[tone],
        className,
      ].join(' ')}
    >
      {dot ? (
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} />
      ) : null}
      {children}
    </span>
  );
}
