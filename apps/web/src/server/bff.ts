import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

export interface BffConfig {
  apiOrigin: string;
  publicOrigin: string;
  internalToken: string;
}

export interface BffDependencies {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

const MAX_REQUEST_BYTES = 65_536;
const MAX_RESPONSE_BYTES = 1_048_576;
const DEFAULT_TIMEOUT_MS = 10_000;
const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const ORGANIZATION = `organizations/${UUID}`;
const SESSION_COOKIES = new Set(['__Host-session', '__Host-presession']);
const COOKIE_VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/;
const REQUEST_ID = new RegExp(`^${UUID}$`, 'i');

const ROUTES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [
    /^auth\/(register|verify-email|login|forgot-password|reset-password|logout|logout-all|reauth)$/,
    ['POST'],
  ],
  [/^auth\/csrf$/, ['GET']],
  [/^auth\/sessions$/, ['GET']],
  [new RegExp(`^auth/sessions/${UUID}$`), ['DELETE']],
  [/^me(?:\/organizations)?$/, ['GET']],
  [/^organizations$/, ['POST']],
  [/^invitations\/accept$/, ['POST']],
  [/^health\/(live|ready)$/, ['GET']],
  [new RegExp(`^${ORGANIZATION}$`), ['GET', 'PATCH']],
  [new RegExp(`^${ORGANIZATION}/ownership-transfer$`), ['POST']],
  [new RegExp(`^${ORGANIZATION}/members$`), ['GET']],
  [new RegExp(`^${ORGANIZATION}/members/${UUID}$`), ['PATCH', 'DELETE']],
  [new RegExp(`^${ORGANIZATION}/invitations$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/invitations/${UUID}$`), ['DELETE']],
  [new RegExp(`^${ORGANIZATION}/teams$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/teams/${UUID}$`), ['GET', 'PATCH']],
  [new RegExp(`^${ORGANIZATION}/teams/${UUID}/(archive|restore)$`), ['POST']],
  [new RegExp(`^${ORGANIZATION}/teams/${UUID}/members$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/teams/${UUID}/members/${UUID}$`), ['DELETE']],
  [new RegExp(`^${ORGANIZATION}/projects$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/projects/${UUID}$`), ['GET', 'PATCH']],
  [new RegExp(`^${ORGANIZATION}/projects/${UUID}/assignees$`), ['GET']],
  [new RegExp(`^${ORGANIZATION}/projects/${UUID}/(archive|restore)$`), ['POST']],
  [new RegExp(`^${ORGANIZATION}/projects/${UUID}/tasks$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/tasks$`), ['GET']],
  [new RegExp(`^${ORGANIZATION}/tasks/${UUID}$`), ['GET', 'PATCH', 'DELETE']],
  [new RegExp(`^${ORGANIZATION}/tasks/${UUID}/comments$`), ['GET', 'POST']],
  [new RegExp(`^${ORGANIZATION}/comments/${UUID}$`), ['PATCH', 'DELETE']],
  [new RegExp(`^${ORGANIZATION}/(dashboard|admin-dashboard|audit-events|billing)$`), ['GET']],
  [new RegExp(`^${ORGANIZATION}/billing/(checkout-sessions|portal-sessions)$`), ['POST']],
  [new RegExp(`^${ORGANIZATION}/billing/simulation-events$`), ['POST']],
  [new RegExp(`^${ORGANIZATION}/billing/operations/${UUID}$`), ['GET']],
];

class BffFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
  ) {
    super(code);
  }
}

function privateHeaders(requestId: string): Headers {
  return new Headers({
    'cache-control': 'private, no-store, max-age=0',
    pragma: 'no-cache',
    vary: 'Cookie',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-request-id': requestId,
  });
}

function problem(error: BffFailure, requestId: string): Response {
  const headers = privateHeaders(requestId);
  headers.set('content-type', 'application/problem+json');
  return new Response(
    JSON.stringify({
      type: 'about:blank',
      title: error.title,
      status: error.status,
      code: error.code,
      requestId,
    }),
    { status: error.status, headers },
  );
}

function validateConfig(config: BffConfig): void {
  try {
    const api = new URL(config.apiOrigin);
    const origin = new URL(config.publicOrigin);
    if (
      !['http:', 'https:'].includes(api.protocol) ||
      api.pathname !== '/' ||
      api.username ||
      api.password ||
      api.search ||
      api.hash ||
      origin.protocol !== 'https:' ||
      origin.origin !== config.publicOrigin ||
      !/^[A-Za-z0-9._~+/-]{32,256}$/.test(config.internalToken)
    ) {
      throw new Error('Invalid BFF configuration');
    }
  } catch {
    throw new BffFailure(503, 'BFF_UNAVAILABLE', 'Application connection unavailable');
  }
}

function validateRoute(request: Request, segments: readonly string[]): string {
  if (!segments.length || segments.some((segment) => !/^[a-z0-9-]+$/.test(segment))) {
    throw new BffFailure(400, 'INVALID_PATH', 'Invalid API path');
  }
  const path = segments.join('/');
  const url = new URL(request.url);
  if (url.pathname !== `/api/v1/${path}` || url.search.length > 8192) {
    throw new BffFailure(400, 'INVALID_PATH', 'Invalid API path');
  }
  const route = ROUTES.find(([pattern]) => pattern.test(path));
  if (!route) throw new BffFailure(404, 'ROUTE_NOT_FOUND', 'API route not found');
  if (!route[1].includes(request.method)) {
    throw new BffFailure(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
  }
  return path;
}

function filteredCookies(value: string | null): string | undefined {
  if (!value) return undefined;
  const cookies = new Map<string, string>();
  for (const part of value.split(';')) {
    const equals = part.indexOf('=');
    if (equals < 0) continue;
    const name = part.slice(0, equals).trim();
    if (!SESSION_COOKIES.has(name)) continue;
    const token = part.slice(equals + 1).trim();
    if (cookies.has(name) || !COOKIE_VALUE.test(token) || token.length > 1024) {
      throw new BffFailure(400, 'INVALID_COOKIE', 'Invalid session cookie');
    }
    cookies.set(name, token);
  }
  return cookies.size
    ? [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    : undefined;
}

function forwardedHeaders(request: Request, config: BffConfig, requestId: string): Headers {
  const headers = new Headers({
    accept: 'application/json',
    'x-bff-token': config.internalToken,
    'x-request-id': requestId,
  });
  const cookie = filteredCookies(request.headers.get('cookie'));
  if (cookie) headers.set('cookie', cookie);
  const edgeIp = request.headers.get('x-trusted-client-ip') ?? '';
  headers.set('x-bff-client-ip', isIP(edgeIp) ? edgeIp : 'unknown');
  for (const name of ['x-csrf-token', 'if-match', 'idempotency-key']) {
    const value = request.headers.get(name);
    if (value) {
      if (value.length > 512) throw new BffFailure(400, 'INVALID_HEADER', 'Invalid request header');
      headers.set(name, value);
    }
  }
  if (request.method !== 'GET') {
    if (request.headers.get('origin') !== config.publicOrigin || !headers.has('x-csrf-token')) {
      throw new BffFailure(403, 'ORIGIN_OR_CSRF_REJECTED', 'Request origin or CSRF token rejected');
    }
    if (
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
    ) {
      throw new BffFailure(415, 'JSON_REQUIRED', 'JSON content type required');
    }
    headers.set('origin', config.publicOrigin);
    headers.set('content-type', 'application/json');
  }
  return headers;
}

async function boundedText(
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
  signal: AbortSignal,
  upstream: boolean,
): Promise<string> {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw signal.reason;
      const { done, value } = await reader.read();
      if (signal.aborted) throw signal.reason;
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new BffFailure(
          upstream ? 502 : 413,
          upstream ? 'UPSTREAM_INVALID' : 'BODY_TOO_LARGE',
          upstream ? 'Invalid API response' : 'Request body too large',
        );
      }
      chunks.push(value);
    }
    const all = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(all);
    } catch {
      throw new BffFailure(
        upstream ? 502 : 400,
        'INVALID_ENCODING',
        upstream ? 'Invalid API response' : 'Invalid request encoding',
      );
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

function safeAuthCookie(cookie: string): string | undefined {
  const [pair, ...parts] = cookie.split(';');
  const equals = pair?.indexOf('=') ?? -1;
  const name = pair?.slice(0, equals).trim() ?? '';
  if (!SESSION_COOKIES.has(name)) return undefined;
  const value = pair?.slice(equals + 1) ?? '';
  const attributes = new Map<string, string>();
  for (const part of parts) {
    const split = part.indexOf('=');
    const key = (split < 0 ? part : part.slice(0, split)).trim().toLowerCase();
    const content = split < 0 ? '' : part.slice(split + 1).trim();
    if (!key || attributes.has(key))
      throw new BffFailure(502, 'UNSAFE_AUTH_COOKIE', 'Invalid API session response');
    attributes.set(key, content);
  }
  if (
    !COOKIE_VALUE.test(value) ||
    value.length > 1024 ||
    !attributes.has('secure') ||
    attributes.get('secure') !== '' ||
    !attributes.has('httponly') ||
    attributes.get('httponly') !== '' ||
    attributes.get('samesite')?.toLowerCase() !== 'lax' ||
    attributes.get('path') !== '/' ||
    [...attributes.keys()].some(
      (key) => !['secure', 'httponly', 'samesite', 'path', 'max-age', 'expires'].includes(key),
    )
  ) {
    throw new BffFailure(502, 'UNSAFE_AUTH_COOKIE', 'Invalid API session response');
  }
  let result = `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax`;
  const maxAge = attributes.get('max-age');
  if (maxAge !== undefined) {
    if (!/^-?\d{1,7}$/.test(maxAge) || Number(maxAge) > 604_800 || Number(maxAge) < -1) {
      throw new BffFailure(502, 'UNSAFE_AUTH_COOKIE', 'Invalid API session response');
    }
    result += `; Max-Age=${Number(maxAge)}`;
  }
  const expires = attributes.get('expires');
  if (expires !== undefined) {
    const date = new Date(expires);
    if (Number.isNaN(date.valueOf()))
      throw new BffFailure(502, 'UNSAFE_AUTH_COOKIE', 'Invalid API session response');
    result += `; Expires=${date.toUTCString()}`;
  }
  return result;
}

async function performProxy(
  request: Request,
  path: string,
  config: BffConfig,
  headers: Headers,
  requestId: string,
  fetcher: typeof globalThis.fetch,
  signal: AbortSignal,
): Promise<Response> {
  const text =
    request.method === 'GET'
      ? ''
      : await boundedText(request.body, MAX_REQUEST_BYTES, signal, false);
  if (request.method !== 'GET' && (text || request.method !== 'DELETE')) {
    try {
      JSON.parse(text);
    } catch {
      throw new BffFailure(400, 'INVALID_JSON', 'Invalid JSON request');
    }
  }
  const upstream = await fetcher(
    `${config.apiOrigin.replace(/\/$/, '')}/api/v1/${path}${new URL(request.url).search}`,
    {
      method: request.method,
      headers,
      body: text || undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal,
    },
  );
  if (upstream.status >= 300 && upstream.status < 400) {
    await upstream.body?.cancel();
    throw new BffFailure(502, 'UPSTREAM_REDIRECT_REJECTED', 'Invalid API response');
  }
  if (upstream.status >= 500) {
    await upstream.body?.cancel();
    throw new BffFailure(upstream.status, 'UPSTREAM_FAILURE', 'Application API unavailable');
  }
  const outgoing = privateHeaders(requestId);
  const etag = upstream.headers.get('etag');
  if (etag && etag.length <= 128) outgoing.set('etag', etag);
  const retryAfter = upstream.headers.get('retry-after');
  if (retryAfter && /^\d{1,8}$/.test(retryAfter)) outgoing.set('retry-after', retryAfter);
  if (path.startsWith('auth/')) {
    const seen = new Set<string>();
    for (const cookie of upstream.headers.getSetCookie()) {
      const safe = safeAuthCookie(cookie);
      if (!safe) continue;
      const name = safe.slice(0, safe.indexOf('='));
      if (seen.has(name))
        throw new BffFailure(502, 'UNSAFE_AUTH_COOKIE', 'Invalid API session response');
      seen.add(name);
      outgoing.append('set-cookie', safe);
    }
  }
  if (upstream.status === 204) return new Response(null, { status: 204, headers: outgoing });
  const contentType = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (!['application/json', 'application/problem+json'].includes(contentType ?? '')) {
    await upstream.body?.cancel();
    throw new BffFailure(502, 'UPSTREAM_INVALID', 'Invalid API response');
  }
  const body = await boundedText(upstream.body, MAX_RESPONSE_BYTES, signal, true);
  try {
    JSON.parse(body);
  } catch {
    throw new BffFailure(502, 'UPSTREAM_INVALID', 'Invalid API response');
  }
  outgoing.set('content-type', `${contentType}; charset=utf-8`);
  return new Response(body, { status: upstream.status, headers: outgoing });
}

/** Closed, per-request transport only: NestJS retains authentication and domain authority. */
export async function proxyRequest(
  request: Request,
  segments: readonly string[],
  config: BffConfig,
  dependencies: BffDependencies = {},
): Promise<Response> {
  const suppliedId = request.headers.get('x-request-id') ?? '';
  const requestId = REQUEST_ID.test(suppliedId) ? suppliedId : randomUUID();
  let cleanup = () => {};
  try {
    validateConfig(config);
    const path = validateRoute(request, segments);
    const headers = forwardedHeaders(request, config, requestId);
    if (request.signal.aborted) throw new BffFailure(499, 'REQUEST_CANCELLED', 'Request cancelled');
    const controller = new AbortController();
    const timeoutMs = Math.min(
      Math.max(dependencies.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1),
      DEFAULT_TIMEOUT_MS,
    );
    const deadline = new Promise<never>((_resolve, reject) => {
      const stop = (error: BffFailure) => {
        controller.abort(error);
        reject(error);
      };
      const timer = setTimeout(
        () => stop(new BffFailure(504, 'API_TIMEOUT', 'Application API timed out')),
        timeoutMs,
      );
      const cancelled = () => stop(new BffFailure(499, 'REQUEST_CANCELLED', 'Request cancelled'));
      request.signal.addEventListener('abort', cancelled, { once: true });
      cleanup = () => {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', cancelled);
      };
    });
    return await Promise.race([
      performProxy(
        request,
        path,
        config,
        headers,
        requestId,
        dependencies.fetch ?? globalThis.fetch,
        controller.signal,
      ),
      deadline,
    ]);
  } catch (error) {
    return problem(
      error instanceof BffFailure
        ? error
        : new BffFailure(502, 'API_UNAVAILABLE', 'Application API unavailable'),
      requestId,
    );
  } finally {
    cleanup();
  }
}
