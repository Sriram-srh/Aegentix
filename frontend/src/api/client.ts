/**
 * AEGENTIX API client.
 *
 * - Cookie-based auth (`credentials: 'include'`); tokens are never persisted in JS storage.
 * - CSRF double-submit: the token lives in memory (set from login/me responses) with a
 *   readable-cookie fallback, and is attached as `X-CSRF-Token` on unsafe methods.
 * - Structured backend errors `{ error: { code, message, details? } }` become `ApiError`.
 */

import type { ApiErrorEnvelope, QueryValue } from '../types/api';

export const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
).replace(/\/+$/, '');

export const CSRF_HEADER = 'X-CSRF-Token';
export const CSRF_COOKIE = 'aegentix_csrf_token';

const UNSAFE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const AUTH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/me', '/auth/logout']);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { details?: unknown; retryAfter?: number | null } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.retryAfter = options.retryAfter ?? null;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/* ------------------------------------------------------------------ CSRF */

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token && token.length > 0 ? token : null;
}

export function getCsrfToken(): string | null {
  if (csrfToken) return csrfToken;
  if (typeof document === 'undefined') return null;
  const match = document.cookie.split('; ').find((part) => part.startsWith(`${CSRF_COOKIE}=`));
  if (!match) return null;
  const value = decodeURIComponent(match.slice(CSRF_COOKIE.length + 1));
  return value.length > 0 ? value : null;
}

/* ------------------------------------------------------- unauthorized hook */

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

/* ------------------------------------------------------------- helpers */

export function buildQuery(params: Record<string, QueryValue> | undefined): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function parseRetryAfter(response: Response): number | null {
  const raw = response.headers.get('Retry-After');
  if (!raw) return null;
  const seconds = Number.parseInt(raw, 10);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function fallbackMessage(status: number): string {
  if (status === 401) return 'Authentication is required.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return 'The requested resource was not found.';
  if (status === 409) return 'The request conflicts with the current state.';
  if (status === 422) return 'The submitted data is invalid.';
  if (status === 429) return 'Too many requests. Please try again later.';
  if (status >= 500) return 'The server could not complete the request. Please try again.';
  return 'The request could not be completed.';
}

function fallbackCode(status: number): string {
  if (status === 401) return 'AUTHENTICATION_REQUIRED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 422) return 'VALIDATION_ERROR';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'INTERNAL_ERROR';
  return 'HTTP_ERROR';
}

async function parseErrorBody(
  response: Response,
): Promise<{ code: string; message: string; details?: unknown }> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const envelope = payload as Partial<ApiErrorEnvelope> | null;
  const error = envelope && typeof envelope === 'object' ? envelope.error : undefined;
  if (error && typeof error === 'object' && typeof error.message === 'string') {
    return {
      code:
        typeof error.code === 'string' && error.code ? error.code : fallbackCode(response.status),
      message: error.message,
      details: error.details,
    };
  }
  return {
    code: fallbackCode(response.status),
    message: fallbackMessage(response.status),
  };
}

/**
 * Perform an API request and return the parsed JSON body.
 * Throws `ApiError` for non-2xx responses and network failures.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const url = `${API_BASE}${path}${buildQuery(options.query)}`;
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };

  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  if (UNSAFE_METHODS.has(method)) {
    const token = getCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(0, 'REQUEST_ABORTED', 'The request was cancelled.');
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the AEGENTIX API. Check your connection and try again.',
    );
  }

  if (response.status === 204) return undefined as T;

  if (!response.ok) {
    const parsed = await parseErrorBody(response);
    const apiError = new ApiError(response.status, parsed.code, parsed.message, {
      details: parsed.details,
      retryAfter: response.status === 429 ? (parseRetryAfter(response) ?? 60) : null,
    });
    const isAuthPath = AUTH_PATHS.has(path);
    if (response.status === 401 && !isAuthPath && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw apiError;
  }

  if (response.status === 205) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'The server returned an unreadable response.',
    );
  }
}

export const api = {
  get: <T>(path: string, query?: Record<string, QueryValue>, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'GET', query, signal }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
};
