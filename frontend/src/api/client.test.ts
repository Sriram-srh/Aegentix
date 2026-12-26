import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  API_BASE,
  ApiError,
  CSRF_COOKIE,
  CSRF_HEADER,
  api,
  apiRequest,
  buildQuery,
  getCsrfToken,
  isApiError,
  setCsrfToken,
  setUnauthorizedHandler,
} from './client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('api client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setCsrfToken(null);
    setUnauthorizedHandler(null);
    document.cookie = `${CSRF_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setCsrfToken(null);
    setUnauthorizedHandler(null);
  });

  it('defaults to the same-origin /api/v1 base URL', () => {
    expect(API_BASE).toBe('/api/v1');
  });

  it('buildQuery skips empty values and encodes the rest', () => {
    expect(buildQuery({ a: 1, b: '', c: null, d: undefined, e: 'x y', f: false })).toBe(
      '?a=1&e=x+y&f=false',
    );
    expect(buildQuery({})).toBe('');
    expect(buildQuery(undefined)).toBe('');
  });

  it('adds the CSRF header on unsafe methods only, from memory', async () => {
    setCsrfToken('csrf-memory');
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));

    await api.post('/agent/chat', { message: 'hi' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/agent/chat');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)[CSRF_HEADER]).toBe('csrf-memory');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ message: 'hi' }));

    fetchMock.mockResolvedValue(jsonResponse([]));
    await api.get('/tools');
    const [getUrl, getInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(getUrl).toBe('/api/v1/tools');
    expect((getInit.headers as Record<string, string>)[CSRF_HEADER]).toBeUndefined();
    expect(getInit.body).toBeUndefined();
  });

  it('falls back to the readable CSRF cookie when memory has no token', async () => {
    document.cookie = `${CSRF_COOKIE}=cookie-token; path=/`;
    expect(getCsrfToken()).toBe('cookie-token');

    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    await api.patch('/tools/1', { is_enabled: true });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)[CSRF_HEADER]).toBe('cookie-token');
  });

  it('does not attach a CSRF header when no token is available', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    await api.post('/auth/login', { username: 'a', password: 'b' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)[CSRF_HEADER]).toBeUndefined();
  });

  it('turns the structured error envelope into ApiError with code, message and details', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'APPROVAL_EXPIRED',
            message: 'This approval request has expired.',
            details: { approval_id: 7 },
          },
        },
        409,
      ),
    );

    const error = await api.post('/approvals/7/approve').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(409);
    expect(apiError.code).toBe('APPROVAL_EXPIRED');
    expect(apiError.message).toBe('This approval request has expired.');
    expect(apiError.details).toEqual({ approval_id: 7 });
    expect(isApiError(error)).toBe(true);
  });

  it('uses safe fallbacks for non-JSON error responses and never echoes raw bodies', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>stack trace at line 42</html>', { status: 500 }),
    );
    const error = (await api.get('/tools').catch((err: unknown) => err)) as ApiError;
    expect(error.status).toBe(500);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).not.toContain('stack trace');
  });

  it('maps rate-limit responses to Retry-After seconds', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, 429, {
        'Retry-After': '17',
      }),
    );
    const withHeader = (await api
      .post('/agent/chat', { message: 'x' })
      .catch((e) => e)) as ApiError;
    expect(withHeader.retryAfter).toBe(17);

    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, 429),
    );
    const withoutHeader = (await api
      .post('/agent/chat', { message: 'x' })
      .catch((e) => e)) as ApiError;
    expect(withoutHeader.retryAfter).toBe(60);
  });

  it('invokes the unauthorized handler on 401 for protected paths only', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in.' } }, 401),
    );

    await expect(api.get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    await expect(api.post('/auth/login', { username: 'a', password: 'b' })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(handler).not.toHaveBeenCalled();

    await expect(api.get('/dashboard/summary')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('reports network failures and aborted requests with distinct codes', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const network = (await api.get('/tools').catch((e) => e)) as ApiError;
    expect(network.status).toBe(0);
    expect(network.code).toBe('NETWORK_ERROR');

    fetchMock.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
    const aborted = (await apiRequest('/tools', { signal: new AbortController().signal }).catch(
      (e) => e,
    )) as ApiError;
    expect(aborted.status).toBe(0);
    expect(aborted.code).toBe('REQUEST_ABORTED');
  });

  it('handles 204 and 205 responses without parsing a body', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 205 }));
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
  });

  it('reports unreadable successful responses as INVALID_RESPONSE', async () => {
    fetchMock.mockResolvedValue(new Response('not-json', { status: 200 }));
    const error = (await api.get('/auth/me').catch((e) => e)) as ApiError;
    expect(error.status).toBe(200);
    expect(error.code).toBe('INVALID_RESPONSE');
  });
});
