import 'server-only';
import type { BffConfig } from './bff';
import { webRuntime } from '../../../../packages/runtime/src/config';

/** Read on the server at request time, so builds never require runtime secrets. */
export function bffEnvironment(): BffConfig {
  try {
    return webRuntime();
  } catch {
    // Closed proxy validation returns a bounded private 503 without forwarding.
    return { apiOrigin: '', publicOrigin: '', internalToken: '' };
  }
}
