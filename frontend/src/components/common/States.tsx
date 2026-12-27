import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, Loader2, RefreshCw, type LucideIcon } from 'lucide-react';
import { Button } from './Button';
import { describeError } from '../../utils/errors';

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <Loader2 aria-hidden="true" className={`animate-spin ${className}`} />;
}

export interface LoadingStateProps {
  label?: string;
  rows?: number;
  className?: string;
}

/** Inline glass-style loading state with optional skeleton rows. */
export function LoadingState({ label = 'Loading…', rows = 0, className = '' }: LoadingStateProps) {
  return (
    <div role="status" aria-live="polite" className={`space-y-3 ${className}`}>
      <div className="flex items-center gap-2.5 text-sm text-ink-2">
        <Spinner className="h-4 w-4 text-accent" />
        <span>{label}</span>
      </div>
      {rows > 0 ? (
        <div className="space-y-2.5" aria-hidden="true">
          {Array.from({ length: rows }).map((_, index) => (
            <div
              key={index}
              className="h-11 animate-pulse-soft rounded-2xl border border-rule/70 bg-paper-2/55"
              style={{ animationDelay: `${index * 90}ms` }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  className?: string;
}

/** Error panel that shows only the safe, structured message (never stack traces). */
export function ErrorState({
  error,
  title,
  onRetry,
  retryLabel = 'Try again',
  compact = false,
  className = '',
}: ErrorStateProps) {
  const described = describeError(error);
  return (
    <div
      role="alert"
      className={[
        'rounded-2xl border border-danger/35 bg-danger-soft/65 backdrop-blur-md',
        compact ? 'p-4' : 'p-5',
        className,
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-danger/15 text-danger">
          <AlertTriangle aria-hidden="true" className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-ink">{title ?? described.title}</p>
          <p className="mt-1 break-words text-sm leading-relaxed text-ink-2">{described.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
            {described.code ? (
              <span className="rounded-md border border-rule-strong/60 bg-paper-2/80 px-2 py-0.5 font-mono text-[11px] text-ink-2">
                {described.code}
              </span>
            ) : null}
            {described.status ? <span className="num">HTTP {described.status}</span> : null}
          </div>
          {onRetry ? (
            <div className="mt-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={onRetry}
                icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
              >
                {retryLabel}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className = '',
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-rule-strong/75 bg-paper-2/40 text-center',
        compact ? 'px-4 py-7' : 'px-6 py-12',
        className,
      ].join(' ')}
    >
      <span className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 bg-paper-2/80 text-info shadow-glass-sm dark:border-white/10">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <p className="font-display text-base font-semibold text-ink">{title}</p>
      {description ? (
        <div className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-2">{description}</div>
      ) : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
