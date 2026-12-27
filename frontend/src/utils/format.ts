/** Formatting helpers. All timestamps are rendered in IST (UTC+05:30) using 12-hour AM/PM format. */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toIstParts(date: Date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const hours24 = ist.getUTCHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return {
    day: pad2(ist.getUTCDate()),
    month: MONTHS[ist.getUTCMonth()] ?? '',
    year: ist.getUTCFullYear(),
    hours: pad2(hours12),
    minutes: pad2(ist.getUTCMinutes()),
    seconds: pad2(ist.getUTCSeconds()),
    period,
  };
}

/** "25 Dec 2026, 07:33 PM IST" */
export function formatDateTime(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  const { day, month, year, hours, minutes, period } = toIstParts(date);
  return `${day} ${month} ${year}, ${hours}:${minutes} ${period} IST`;
}

/** "25 Dec 2026, 07:33:09 PM IST" */
export function formatDateTimeFull(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  const { day, month, year, hours, minutes, seconds, period } = toIstParts(date);
  return `${day} ${month} ${year}, ${hours}:${minutes}:${seconds} ${period} IST`;
}

/** "07:33:09 PM IST" */
export function formatTime(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  const { hours, minutes, seconds, period } = toIstParts(date);
  return `${hours}:${minutes}:${seconds} ${period} IST`;
}

/** Short relative label such as "just now", "4m ago", "3d ago". */
export function formatRelative(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  const date = parseDate(value);
  if (!date) return '—';
  const diffSeconds = Math.floor((nowMs - date.getTime()) / 1000);
  if (diffSeconds < 0) return 'in the future';
  if (diffSeconds < 10) return 'just now';
  if (diffSeconds < 60) return `${diffSeconds}s ago`;
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDateTime(value);
}

/** Countdown to an expiry timestamp. Returns "expired" once the deadline has passed. */
export function formatCountdown(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  const date = parseDate(expiresAt);
  if (!date) return '—';
  let remaining = Math.floor((date.getTime() - nowMs) / 1000);
  if (remaining <= 0) return 'expired';
  const days = Math.floor(remaining / 86400);
  remaining -= days * 86400;
  const hours = Math.floor(remaining / 3600);
  remaining -= hours * 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining - minutes * 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${pad2(minutes)}m`;
  if (minutes > 0) return `${minutes}m ${pad2(seconds)}s`;
  return `${seconds}s`;
}

/** Human duration between two timestamps ("820 ms", "3.2 s", "1m 04s"). */
export function formatDuration(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const from = parseDate(start);
  const to = parseDate(end);
  if (!from || !to) return '—';
  const ms = to.getTime() - from.getTime();
  if (ms < 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${pad2(seconds)}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${pad2(minutes % 60)}m`;
}

export function formatJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function shortHash(hash: string, length = 12): string {
  if (hash.length <= length) return hash;
  return `${hash.slice(0, length)}…`;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function initials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? (parts[1]?.[0] ?? '') : (parts[0]?.[1] ?? '');
  return `${first}${second}`.toUpperCase();
}
