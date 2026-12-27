import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { errorCode, errorMessage, describeError } from './errors';
import {
  formatCountdown,
  formatDateTime,
  formatDateTimeFull,
  formatDuration,
  formatNumber,
  formatRelative,
  formatTime,
  pluralize,
  shortHash,
  truncate,
} from './format';
import {
  ALL_ROLES,
  canChat,
  canManageTools,
  canManageUsers,
  canReadAudit,
  isReviewerRole,
} from './roles';

describe('presentation role helpers (not a security boundary)', () => {
  it('grants admin-only capabilities to ADMIN only', () => {
    for (const helper of [canManageTools, canManageUsers, canReadAudit]) {
      expect(helper('ADMIN')).toBe(true);
      expect(helper('OPERATOR')).toBe(false);
      expect(helper('VIEWER')).toBe(false);
      expect(helper(null)).toBe(false);
      expect(helper(undefined)).toBe(false);
    }
  });

  it('treats ADMIN and OPERATOR as reviewers, others not', () => {
    expect(isReviewerRole('ADMIN')).toBe(true);
    expect(isReviewerRole('OPERATOR')).toBe(true);
    expect(isReviewerRole('VIEWER')).toBe(false);
    expect(isReviewerRole(undefined)).toBe(false);
  });

  it('lets every known role chat but no unknown role', () => {
    expect(ALL_ROLES).toEqual(['VIEWER', 'OPERATOR', 'ADMIN']);
    for (const role of ALL_ROLES) expect(canChat(role)).toBe(true);
    expect(canChat(null)).toBe(false);
  });
});

describe('format helpers', () => {
  it('renders IST 12-hour timestamps consistently', () => {
    expect(formatDateTime('2026-12-25T14:03:09Z')).toBe('25 Dec 2026, 07:33 PM IST');
    expect(formatDateTimeFull('2026-12-25T14:03:09Z')).toBe('25 Dec 2026, 07:33:09 PM IST');
    expect(formatTime('2026-12-25T14:03:09Z')).toBe('07:33:09 PM IST');
    expect(formatDateTime('2026-12-25T18:30:00Z')).toBe('26 Dec 2026, 12:00 AM IST');
    expect(formatDateTime('2026-12-25T06:30:00Z')).toBe('25 Dec 2026, 12:00 PM IST');
  });

  it('returns a dash for missing or invalid timestamps', () => {
    expect(formatDateTime(null)).toBe('\u2014');
    expect(formatDateTimeFull('not-a-date')).toBe('\u2014');
    expect(formatTime(undefined)).toBe('\u2014');
    expect(formatDuration('2026-12-25T14:00:00Z', null)).toBe('\u2014');
  });

  it('formats relative times and countdowns', () => {
    const now = Date.parse('2026-12-25T14:05:00Z');
    expect(formatRelative('2026-12-25T14:04:58Z', now)).toBe('just now');
    expect(formatRelative('2026-12-25T14:03:00Z', now)).toBe('2m ago');
    expect(formatRelative('2026-12-25T12:05:00Z', now)).toBe('2h ago');
    expect(formatRelative('2026-12-25T14:06:00Z', now)).toBe('in the future');

    expect(formatCountdown('2026-12-25T14:04:00Z', now)).toBe('expired');
    expect(formatCountdown('2026-12-25T14:05:45Z', now)).toBe('45s');
    expect(formatCountdown('2026-12-25T14:08:05Z', now)).toBe('3m 05s');
    expect(formatCountdown('2026-12-26T16:05:00Z', now)).toBe('1d 2h');
  });

  it('formats durations from milliseconds to minutes', () => {
    expect(formatDuration('2026-12-25T14:00:00Z', '2026-12-25T14:00:00.820Z')).toBe('820 ms');
    expect(formatDuration('2026-12-25T14:00:00Z', '2026-12-25T14:00:03.200Z')).toBe('3.2 s');
    expect(formatDuration('2026-12-25T14:00:00Z', '2026-12-25T14:01:04Z')).toBe('1m 04s');
  });

  it('formats numbers, pluralization, truncation and hashes', () => {
    expect(formatNumber(1234567)).toMatch(/1[,\s.]?234[,\s.]?567/);
    expect(pluralize(1, 'tool')).toBe('1 tool');
    expect(pluralize(2, 'tool')).toBe('2 tools');
    expect(truncate('abcdefghij', 6)).toBe('abcde\u2026');
    expect(truncate('abc', 6)).toBe('abc');
    expect(shortHash('0123456789abcdef', 8)).toBe('01234567\u2026');
  });
});

describe('error descriptions', () => {
  it('describes structured API errors without stack traces', () => {
    const error = new ApiError(429, 'RATE_LIMITED', 'Too many requests.', { retryAfter: 12 });
    const described = describeError(error);
    expect(described.title).toBe('Too many requests');
    expect(described.message).toContain('Try again in 12 seconds.');
    expect(described.code).toBe('RATE_LIMITED');
    expect(errorCode(error)).toBe('RATE_LIMITED');
    expect(errorMessage(error)).toContain('Too many requests.');
  });

  it('falls back safely for unknown values', () => {
    expect(describeError(undefined).message).toBe(
      'An unexpected error occurred. Please try again.',
    );
    expect(describeError(new Error('plain')).title).toBe('Something went wrong');
    expect(errorCode(new Error('plain'))).toBeNull();
  });
});
