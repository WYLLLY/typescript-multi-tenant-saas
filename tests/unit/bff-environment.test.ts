import { afterEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { handleBrowserApi } from '../../apps/web/src/server/adapter';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it('refuses private forwarding with a bounded no-store response when runtime configuration is invalid', async () => {
  vi.stubEnv('APP_MODE', 'local');
  vi.stubEnv('PUBLIC_ORIGIN', 'http://localhost:3443');
  const fetcher = vi.spyOn(globalThis, 'fetch');
  const response = await handleBrowserApi(
    new Request('https://localhost:3443/api/v1/me?token=synthetic-private'),
    ['me'],
  );
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).not.toContain('synthetic-private');
  expect(fetcher).not.toHaveBeenCalled();
});
