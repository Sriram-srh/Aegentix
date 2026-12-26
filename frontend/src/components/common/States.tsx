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

/** Inline ledger-style loading state with optional skeleton rows. */
export function LoadingState({ label = 'Loading…', rows = 0, className = '' }: LoadingStateProps) {
  return (
    <div role="status" aria-live="polite" className={`space-y-3 ${className}`}>
      <div className="flex items-center gap-2.5 text-sm text-ink-2">
        <Spinner className="h-4 w-4 text-accent" />
        <span>{label}</span>
      </div>
      {rows > 0 ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: rows }).map((_, index) => (
            <div
              key={index}
              className="h-10 animate-pulse-soft border border-rule bg-paper-3/50"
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
        'border border-danger/40 bg-danger-soft/50',
        compact ? 'p-3.5' : 'p-5',
        className,
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-ink">{title ?? described.title}</p>
          <p className="mt-1 break-words text-sm leading-relaxed text-ink-2">{described.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
            {described.code ? (
              <span className="border border-rule-strong bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-2">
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
        'flex flex-col items-center justify-center border border-dashed border-rule-strong bg-paper/60 text-center',
        compact ? 'px-4 py-7' : 'px-6 py-12',
        className,
      ].join(' ')}
    >
      <span className="mb-3 inline-flex h-10 w-10 items-center justify-center border border-rule bg-paper-2 text-ink-3">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <p className="font-display text-base font-bold text-ink">{title}</p>
      {description ? (
        <div className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-2">{description}</div>
      ) : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
