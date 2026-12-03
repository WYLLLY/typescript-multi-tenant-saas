'use client';

import { createContext, useContext } from 'react';

export interface Identity {
  id: string;
  email: string;
  displayName: string;
  publicSessionId: string;
}
export const IdentityContext = createContext<Identity | null>(null);
export function useIdentity(): Identity {
  const identity = useContext(IdentityContext);
  if (!identity) throw new Error('Verified identity is missing');
  return identity;
}
