'use client';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export function isCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export interface MutationOptions {
  ifMatch?: number;
  idempotencyKey?: string;
}

/** One browser document owns this transport; it never stores tokens or identity. */
export function createBrowserApi() {
  let generation = 0;
  const pending = new Set<AbortController>();

  const execute = async <T>(
    path: string,
    init: RequestInit,
    expectedGeneration: number,
  ): Promise<T> => {
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
      throw new ApiError(400, 'INVALID_API_PATH');
    }
    if (expectedGeneration !== generation) throw new DOMException('Context changed', 'AbortError');
    const controller = new AbortController();
    const abort = () => controller.abort();
    init.signal?.addEventListener('abort', abort, { once: true });
    if (init.signal?.aborted) controller.abort();
    pending.add(controller);
    try {
      const response = await fetch(`/api/v1${path}`, {
        ...init,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        headers: { accept: 'application/json', ...init.headers },
      });
      if (expectedGeneration !== generation)
        throw new DOMException('Context changed', 'AbortError');
      const data: unknown = response.status === 204 ? undefined : await response.json();
      if (expectedGeneration !== generation)
        throw new DOMException('Context changed', 'AbortError');
      if (!response.ok) {
        const code =
          typeof data === 'object' &&
          data !== null &&
          'code' in data &&
          typeof data.code === 'string'
            ? data.code
            : 'REQUEST_FAILED';
        throw new ApiError(response.status, code);
      }
      return data as T;
    } catch (error) {
      if (isCancelled(error) || error instanceof ApiError) throw error;
      throw new ApiError(0, 'CONNECTION_FAILED');
    } finally {
      pending.delete(controller);
      init.signal?.removeEventListener('abort', abort);
    }
  };

  return {
    get<T>(path: string, signal?: AbortSignal): Promise<T> {
      return execute<T>(path, { method: 'GET', signal }, generation);
    },
    async mutate<T>(
      path: string,
      method: 'POST' | 'PATCH' | 'DELETE',
      body: unknown,
      options: MutationOptions = {},
    ): Promise<T> {
      const mutationHeaders: Record<string, string> = { 'content-type': 'application/json' };
      if (options.ifMatch !== undefined) {
        if (!Number.isSafeInteger(options.ifMatch) || options.ifMatch < 1)
          throw new ApiError(400, 'INVALID_VERSION');
        mutationHeaders['if-match'] = `"${options.ifMatch}"`;
      }
      if (options.idempotencyKey !== undefined) {
        if (!/^[A-Za-z0-9._:-]{16,128}$/.test(options.idempotencyKey))
          throw new ApiError(400, 'INVALID_IDEMPOTENCY_KEY');
        mutationHeaders['idempotency-key'] = options.idempotencyKey;
      }
      const expected = generation;
      const csrf = await execute<{ csrfToken: string }>('/auth/csrf', { method: 'GET' }, expected);
      if (expected !== generation) throw new DOMException('Context changed', 'AbortError');
      if (typeof csrf.csrfToken !== 'string' || !csrf.csrfToken)
        throw new ApiError(403, 'CSRF_REQUIRED');
      return execute<T>(
        path,
        {
          method,
          headers: { ...mutationHeaders, 'x-csrf-token': csrf.csrfToken },
          body: JSON.stringify(body),
        },
        expected,
      );
    },
    cancelAll() {
      generation++;
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}

export type BrowserApi = ReturnType<typeof createBrowserApi>;

export function formError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many attempts. Please wait and try again.';
    if (error.status === 401)
      return 'Unable to sign in. Check your credentials and email verification.';
    if (error.status === 403)
      return 'This request could not be verified. Reload the page and try again.';
    if (error.status === 409)
      return 'This action conflicts with the current account state. Reload and try again.';
    if (error.status === 422 || error.status === 400)
      return 'Check the information you entered or request a new email link.';
  }
  return 'We could not complete the request. Please try again.';
}
