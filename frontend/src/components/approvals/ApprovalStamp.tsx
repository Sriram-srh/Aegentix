import type { BadgeTone } from '../../utils/labels';

export function stampLabel(status: string): string {
  switch (status) {
    case 'PENDING':
      return 'Pending';
    case 'APPROVED':
      return 'Approved';
    case 'EXECUTED':
      return 'Executed';
    case 'REJECTED':
      return 'Rejected';
    case 'EXPIRED':
      return 'Expired';
    case 'FAILED':
      return 'Failed';
    default:
      return status;
  }
}

export function stampTone(
  status: string,
): 'ok' | 'danger' | 'critical' | 'warn' | 'accent' | 'info' | 'neutral' {
  switch (status) {
    case 'PENDING':
      return 'accent';
    case 'APPROVED':
      return 'info';
    case 'EXECUTED':
      return 'ok';
    case 'REJECTED':
      return 'danger';
    case 'EXPIRED':
      return 'warn';
    case 'FAILED':
      return 'critical';
    default:
      return 'neutral';
  }
}

export type StampTone = ReturnType<typeof stampTone>;

export function stampToneClass(tone: StampTone | BadgeTone): string {
  switch (tone) {
    case 'ok':
      return 'stamp-ok';
    case 'danger':
      return 'stamp-danger';
    case 'critical':
      return 'stamp-critical';
    case 'warn':
      return 'stamp-warn';
    case 'accent':
      return 'stamp-accent';
    default:
      return 'stamp-neutral';
  }
}

/** Rotated bordered stamp for approval status. Purely presentational. */
export function ApprovalStamp({
  status,
  size = 'md',
  className = '',
}: {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizeClass =
    size === 'lg' ? 'text-[15px] px-4 py-1.5' : size === 'sm' ? 'text-[10px] px-2 py-0.5' : '';
  return (
    <span
      className={`stamp ${stampToneClass(stampTone(status))} ${sizeClass} ${className}`}
      aria-label={`Status: ${stampLabel(status)}`}
    >
      {stampLabel(status)}
    </span>
  );
}
