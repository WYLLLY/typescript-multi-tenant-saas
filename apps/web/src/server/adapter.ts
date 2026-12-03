import 'server-only';
import { proxyRequest } from './bff';
import { bffEnvironment } from './environment';

export function handleBrowserApi(request: Request, path: readonly string[]): Promise<Response> {
  return proxyRequest(request, path, bffEnvironment());
}
