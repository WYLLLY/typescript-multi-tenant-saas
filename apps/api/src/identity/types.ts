import type { Request } from 'express';
export interface AuthenticatedPrincipal {
  userId: string;
  sessionId: string;
  publicSessionId: string;
  tokenHash: string;
  credentialVersion: number;
  email: string;
  displayName: string;
  csrfToken: string;
  reauthenticatedAt: Date | null;
}
export interface AuthenticatedRequest extends Request {
  principal: AuthenticatedPrincipal;
}
