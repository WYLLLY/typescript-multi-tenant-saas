import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyRequest, type BffConfig } from '../../apps/web/src/server/bff';

const organizationId = 'c1111111-1111-4111-8111-111111111111';
const taskId = 'c2222222-2222-4222-8222-222222222222';
const config: BffConfig = {
  apiOrigin: 'http://api.internal:4100',
  publicOrigin: 'https://app.example.test',
  internalToken: 'synthetic-internal-token-not-a-real-credential',
};

function request(path: string, init: RequestInit = {}) {
  return new Request(`${config.publicOrigin}/api/v1/${path}`, init);
}

function jsonResponse(body: unknown = { ok: true }, init: ResponseInit = {}) {
  return Response.json(body, init);
}

function mutation(path: string, body = '{}', extra: HeadersInit = {}) {
  return request(path, {
    method: 'POST',
    headers: {
      origin: config.publicOrigin,
      'content-type': 'application/json',
      'x-csrf-token': 'synthetic-csrf',
      ...extra,
    },
    body,
  });
}

afterEach(() => vi.useRealTimers());

describe('closed Next.js BFF transport', () => {
  it.each(['dashboard', 'admin-dashboard', 'audit-events'])(
    'keeps the M6 %s endpoint read-only and forwards authorization to Nest',
    async (resource) => {
      const path = `organizations/${organizationId}/${resource}`;
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
      const response = await proxyRequest(request(`${path}?limit=2`), path.split('/'), config, {
        fetch: fetcher,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(String(fetcher.mock.calls[0]![0])).toContain(`${path}?limit=2`);
      expect(
        (await proxyRequest(mutation(path), path.split('/'), config, { fetch: fetcher })).status,
      ).toBe(405);
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it('relays only POST for the local M5 simulator action without bypassing upstream authorization', async () => {
    const path = `organizations/${organizationId}/billing/simulation-events`;
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({ state: 'QUEUED' }, { status: 202 }));
    const response = await proxyRequest(
      mutation(path, JSON.stringify({ operationId: taskId, scenario: 'CHECKOUT_SUCCESS' })),
      path.split('/'),
      config,
      { fetch: fetcher },
    );
    expect(response.status).toBe(202);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const rejected = await proxyRequest(request(path), path.split('/'), config, { fetch: fetcher });
    expect(rejected.status).toBe(405);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    `organizations/${organizationId}/tasks`,
    `organizations/${organizationId}/projects/${taskId}/assignees`,
  ])('forwards the M4 read-only work resource %s', async (path) => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
    const response = await proxyRequest(request(`${path}?limit=25`), path.split('/'), config, {
      fetch: fetcher,
    });
    expect(response.status).toBe(200);
    expect(fetcher.mock.calls[0]![0]).toBe(`${config.apiOrigin}/api/v1/${path}?limit=25`);
    const denied = await proxyRequest(mutation(path), path.split('/'), config, { fetch: fetcher });
    expect(denied.status).toBe(405);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('forwards a permitted API read to the fixed origin without caching', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({ id: 'alice' }));
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 'alice' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe('http://api.internal:4100/api/v1/me');
    expect(options.cache).toBe('no-store');
    expect(options.redirect).toBe('manual');
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('vary')).toContain('Cookie');
  });

  it.each([
    ['unknown', ['unknown'], 'GET'],
    ['webhooks/stripe', ['webhooks', 'stripe'], 'POST'],
    ['auth/login', ['auth', 'login'], 'GET'],
    ['organizations', ['organizations'], 'DELETE'],
    [
      `organizations/${organizationId}/billing`,
      ['organizations', organizationId, 'billing'],
      'PATCH',
    ],
  ])(
    'does not contact the API for an unknown route or method: %s %s',
    async (path, segments, method) => {
      const fetcher = vi.fn();
      const response = await proxyRequest(request(path, { method }), segments, config, {
        fetch: fetcher,
      });
      expect([404, 405]).toContain(response.status);
      expect(fetcher).not.toHaveBeenCalled();
      expect(response.headers.get('cache-control')).toContain('private, no-store');
    },
  );

  it.each([
    ['organizations/bad-id/tasks', ['organizations', 'bad-id', 'tasks']],
    ['auth/%2flogin', ['auth', '%2flogin']],
    ['auth/login', ['auth', '..', 'login']],
    ['auth//login', ['auth', '', 'login']],
    ['auth/login', ['https:', 'evil.example', 'auth', 'login']],
  ])('rejects noncanonical paths and IDs: %s', async (path, segments) => {
    const fetcher = vi.fn();
    const response = await proxyRequest(request(path), segments, config, { fetch: fetcher });
    expect([400, 404]).toContain(response.status);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('preserves filters but cannot change the upstream origin through query parameters', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
    const path = `organizations/${organizationId}/projects`;
    const response = await proxyRequest(
      request(`${path}?q=https%3A%2F%2Fother.example&limit=25`),
      path.split('/'),
      config,
      { fetch: fetcher },
    );
    expect(response.status).toBe(200);
    expect(fetcher.mock.calls[0]![0]).toBe(
      `${config.apiOrigin}/api/v1/${path}?q=https%3A%2F%2Fother.example&limit=25`,
    );
  });

  it('relays only known cookies and allowlisted request headers', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse());
    const path = `organizations/${organizationId}/tasks/${taskId}`;
    const incoming = request(path, {
      method: 'PATCH',
      headers: {
        origin: config.publicOrigin,
        'content-type': 'application/json',
        'x-csrf-token': 'synthetic-csrf',
        cookie: '__Host-session=session-token; analytics=discard; __Host-presession=pre-token',
        authorization: 'Bearer untrusted',
        'x-bff-token': 'untrusted',
        'x-bff-client-ip': '203.0.113.99',
        'x-forwarded-for': '203.0.113.99',
        'x-tenant-id': 'another-organization',
        'x-user-id': 'another-user',
        'x-trusted-client-ip': '192.0.2.10',
        'if-match': '"7"',
        'idempotency-key': 'synthetic-operation',
        'x-request-id': 'not-valid',
      },
      body: '{"status":"DONE"}',
    });
    const response = await proxyRequest(incoming, path.split('/'), config, { fetch: fetcher });
    expect(response.status).toBe(200);
    const headers = new Headers(fetcher.mock.calls[0]![1].headers);
    expect(headers.get('cookie')).toBe('__Host-session=session-token; __Host-presession=pre-token');
    expect(headers.get('x-bff-token')).toBe(config.internalToken);
    expect(headers.get('x-bff-client-ip')).toBe('192.0.2.10');
    expect(headers.get('if-match')).toBe('"7"');
    expect(headers.get('idempotency-key')).toBe('synthetic-operation');
    expect(headers.get('x-request-id')).toMatch(/^[a-f0-9-]{36}$/);
    for (const header of [
      'authorization',
      'x-forwarded-for',
      'x-tenant-id',
      'x-user-id',
      'x-trusted-client-ip',
    ]) {
      expect(headers.has(header)).toBe(false);
    }
  });

  it('does not trust a caller BFF IP when no canonical edge IP is present', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse());
    await proxyRequest(
      request('me', { headers: { 'x-bff-client-ip': '203.0.113.8' } }),
      ['me'],
      config,
      { fetch: fetcher },
    );
    expect(new Headers(fetcher.mock.calls[0]![1].headers).get('x-bff-client-ip')).toBe('unknown');
  });

  it('rejects ambiguous duplicate session cookies instead of choosing one', async () => {
    const fetcher = vi.fn();
    const response = await proxyRequest(
      request('me', { headers: { cookie: '__Host-session=one; __Host-session=two' } }),
      ['me'],
      config,
      { fetch: fetcher },
    );
    expect(response.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['https://evil.example', 'null', 'https://app.example.test.evil.example', ''])(
    'rejects a mutation with invalid Origin: %s',
    async (origin) => {
      const fetcher = vi.fn();
      const response = await proxyRequest(
        mutation('auth/login', '{}', { origin }),
        ['auth', 'login'],
        config,
        { fetch: fetcher },
      );
      expect(response.status).toBe(403);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('requires JSON and a CSRF header before forwarding a mutation', async () => {
    const fetcher = vi.fn();
    const wrongType = await proxyRequest(
      mutation('auth/login', '{}', { 'content-type': 'text/plain' }),
      ['auth', 'login'],
      config,
      { fetch: fetcher },
    );
    const noCsrf = mutation('auth/login');
    noCsrf.headers.delete('x-csrf-token');
    const missingCsrf = await proxyRequest(noCsrf, ['auth', 'login'], config, { fetch: fetcher });
    expect(wrongType.status).toBe(415);
    expect(missingCsrf.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON and oversized bodies without trusting Content-Length', async () => {
    const fetcher = vi.fn();
    const malformed = await proxyRequest(mutation('auth/login', '{'), ['auth', 'login'], config, {
      fetch: fetcher,
    });
    expect(malformed.status).toBe(400);
    const oversized = await proxyRequest(
      mutation('auth/login', JSON.stringify({ value: 'x'.repeat(65_536) }), {
        'content-length': '2',
      }),
      ['auth', 'login'],
      config,
      { fetch: fetcher },
    );
    expect(oversized.status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('bounds a streamed body without a Content-Length header', async () => {
    const fetcher = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(40_000)));
        controller.enqueue(new TextEncoder().encode('x'.repeat(40_000)));
        controller.close();
      },
    });
    const incoming = request('auth/login', {
      method: 'POST',
      body,
      duplex: 'half',
      headers: {
        origin: config.publicOrigin,
        'content-type': 'application/json',
        'x-csrf-token': 'synthetic-csrf',
      },
    } as RequestInit);
    const response = await proxyRequest(incoming, ['auth', 'login'], config, { fetch: fetcher });
    expect(response.status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('relays secure known auth cookies, including deletion, but no arbitrary cookies', async () => {
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append(
      'set-cookie',
      '__Host-session=new-session; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800',
    );
    headers.append(
      'set-cookie',
      '__Host-presession=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
    );
    headers.append('set-cookie', 'tracking=discard; Secure; HttpOnly; SameSite=Lax; Path=/');
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { headers }));
    const response = await proxyRequest(mutation('auth/login'), ['auth', 'login'], config, {
      fetch: fetcher,
    });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.getSetCookie().join(';')).toContain('__Host-session=new-session');
    expect(response.headers.getSetCookie().join(';')).toContain('__Host-presession=;');
    expect(response.headers.getSetCookie().join(';')).not.toContain('tracking');
  });

  it.each([
    '__Host-session=x; HttpOnly; SameSite=Lax; Path=/',
    '__Host-session=x; Secure; SameSite=Lax; Path=/',
    '__Host-session=x; Secure; HttpOnly; SameSite=None; Path=/',
    '__Host-session=x; Secure; HttpOnly; SameSite=Lax; Path=/; Domain=other.example',
    '__Host-session=x; Secure; HttpOnly; SameSite=Lax; Path=/api',
  ])('rejects an unsafe session cookie from the API: %s', async (cookie) => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(jsonResponse({}, { headers: { 'set-cookie': cookie } }));
    const response = await proxyRequest(mutation('auth/login'), ['auth', 'login'], config, {
      fetch: fetcher,
    });
    expect(response.status).toBe(502);
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('never relays cookie issuance on an ordinary data route', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          {},
          { headers: { 'set-cookie': '__Host-session=x; Secure; HttpOnly; SameSite=Lax; Path=/' } },
        ),
      );
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });
    expect(response.status).toBe(200);
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('does not follow or relay upstream redirects', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: 'https://other.example/private' } }),
      );
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });
    expect(response.status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![1].redirect).toBe('manual');
    expect(response.headers.has('location')).toBe(false);
  });

  it('redacts upstream failures and strips uncontrolled response headers', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { detail: 'synthetic-private-upstream-detail' },
          { status: 500, headers: { server: 'internal', 'x-private-debug': 'hidden' } },
        ),
      );
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('synthetic-private-upstream-detail');
    expect(response.headers.has('server')).toBe(false);
    expect(response.headers.has('x-private-debug')).toBe(false);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
  });

  it('forwards allowed response metadata and handles bodyless success', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 204, headers: { etag: '"8"', 'retry-after': '5' } }),
      );
    const path = `organizations/${organizationId}/tasks/${taskId}`;
    const incoming = request(path, {
      method: 'DELETE',
      headers: {
        origin: config.publicOrigin,
        'content-type': 'application/json',
        'x-csrf-token': 'synthetic-csrf',
      },
    });
    const response = await proxyRequest(incoming, path.split('/'), config, { fetch: fetcher });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(response.headers.get('etag')).toBe('"8"');
    expect(response.headers.get('retry-after')).toBe('5');
  });

  it('aborts a timed-out upstream call and does not retry the mutation', async () => {
    vi.useFakeTimers();
    let outgoingSignal: AbortSignal | undefined;
    const fetcher = vi.fn().mockImplementation((_url, options) => {
      outgoingSignal = options.signal;
      return new Promise(() => {});
    });
    const pending = proxyRequest(mutation('auth/login'), ['auth', 'login'], config, {
      fetch: fetcher,
      timeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(100);
    const response = await pending;
    expect(response.status).toBe(504);
    expect(outgoingSignal?.aborted).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
  });

  it('bounds time spent waiting for an unfinished incoming body', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const incoming = request('auth/login', {
      method: 'POST',
      body,
      duplex: 'half',
      headers: {
        origin: config.publicOrigin,
        'content-type': 'application/json',
        'x-csrf-token': 'synthetic-csrf',
      },
    } as RequestInit);
    const pending = proxyRequest(incoming, ['auth', 'login'], config, {
      fetch: fetcher,
      timeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(100);
    expect((await pending).status).toBe(504);
    expect(fetcher).not.toHaveBeenCalled();
    expect(cancelled).toBe(true);
  });

  it('aborts work when the downstream request is cancelled', async () => {
    const controller = new AbortController();
    let outgoingSignal: AbortSignal | undefined;
    let started: (() => void) | undefined;
    const begun = new Promise<void>((resolve) => {
      started = resolve;
    });
    const fetcher = vi.fn().mockImplementation((_url, options) => {
      outgoingSignal = options.signal;
      started?.();
      return new Promise(() => {});
    });
    const pending = proxyRequest(request('me', { signal: controller.signal }), ['me'], config, {
      fetch: fetcher,
    });
    await Promise.race([begun, pending]);
    controller.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    expect(outgoingSignal?.aborted).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects unexpected non-JSON upstream content instead of returning a debug page', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response('<p>synthetic private debug page</p>', {
        headers: { 'content-type': 'text/html' },
      }),
    );
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('synthetic private debug page');
  });

  it('fails closed on a malformed internal origin without exposing configuration', async () => {
    const fetcher = vi.fn();
    const response = await proxyRequest(
      request('me'),
      ['me'],
      { ...config, apiOrigin: 'http://api.internal:4100/unsafe-prefix' },
      { fetch: fetcher },
    );
    expect(response.status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain('api.internal');
  });

  it('redacts network errors without retrying', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('synthetic-internal-network-detail'));
    const response = await proxyRequest(request('me'), ['me'], config, { fetch: fetcher });
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('synthetic-internal-network-detail');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
