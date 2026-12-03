'use client';

import { useState } from 'react';
import { ApiError, isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { useFragmentToken } from './auth-forms';
import { FormMessage } from './auth-page';
import { organizationError } from './organization-common';

export function AcceptInvitationPanel() {
  const { api, navigate } = useApplication();
  const { token, ready } = useFragmentToken();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const accept = async () => {
    if (!token || busy) return;
    setBusy(true);
    setFailure('');
    try {
      const result = await api.mutate<{ organizationId: string }>('/invitations/accept', 'POST', {
        token,
      });
      navigate(`/organizations/${result.organizationId}`, false);
    } catch (error) {
      if (!isCancelled(error))
        setFailure(
          error instanceof ApiError && error.status === 401
            ? 'Sign in with the email that received this invitation, then reopen the invitation link from your email.'
            : error instanceof ApiError && [400, 403, 404, 409].includes(error.status)
              ? 'This invitation could not be accepted. Check the email address you’re signed in with or ask for a new link.'
              : organizationError(error),
        );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {ready && !token ? (
        <FormMessage>Open the invitation link from your email to continue.</FormMessage>
      ) : (
        <p className="field-help">
          You need a verified account using the invited email address. Opening this page alone does
          not accept the invitation.
        </p>
      )}
      {failure ? <FormMessage error>{failure}</FormMessage> : null}
      <button className="primary-button" disabled={!token || busy} onClick={() => void accept()}>
        {busy ? 'Joining…' : 'Accept invitation'}
      </button>
      <p className="auth-footer">
        <a href="/login">Sign in</a> or <a href="/register">create an account</a>, then reopen the
        original email link.
      </p>
    </>
  );
}
