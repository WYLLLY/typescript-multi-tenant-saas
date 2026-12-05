import 'server-only';
import { headers } from 'next/headers';
import { proxyRequest } from './bff';
import { bffEnvironment } from './environment';

/**
 * Request-scoped RSC reads use the same closed transport as browser calls.
 * Cookie-issuing CSRF bootstrap belongs to a browser Route Handler, not an RSC.
 */
export async function readApi(
  path: readonly string[],
  query: URLSearchParams = new URLSearchParams(),
): Promise<Response> {
  if (path.join('/') === 'auth/csrf') {
    throw new Error('CSRF bootstrap requires a browser API request');
  }
  const config = bffEnvironment();
  if (!config.publicOrigin)
    return proxyRequest(new Request('https://localhost/api/v1/me'), path, config);
  const incoming = await headers();
  const outgoing = new Headers();
  for (const name of ['cookie', 'x-trusted-client-ip', 'x-request-id']) {
    const value = incoming.get(name);
    if (value) outgoing.set(name, value);
  }
  const search = query.size ? `?${query}` : '';
  const request = new Request(`${config.publicOrigin}/api/v1/${path.join('/')}${search}`, {
    method: 'GET',
    headers: outgoing,
    cache: 'no-store',
  });
  return proxyRequest(request, path, config);
}
