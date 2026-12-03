import 'server-only';
import type { BffConfig } from './bff';

/** Read on the server at request time, so builds never require runtime secrets. */
export function bffEnvironment(): BffConfig {
  return {
    apiOrigin: process.env.API_INTERNAL_URL ?? '',
    publicOrigin: process.env.PUBLIC_ORIGIN ?? '',
    internalToken: process.env.BFF_TOKEN ?? '',
  };
}
