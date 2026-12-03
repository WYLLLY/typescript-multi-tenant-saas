'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ApiError, formError, isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { FormField, FormMessage } from './auth-page';
import { LocalLink } from './workspace-navigation';
import { IdentityContext, useIdentity, type Identity } from '../client/identity-context';
export { useIdentity } from '../client/identity-context';

interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
export function ProtectedAccount({ children }: { children: ReactNode }) {
  const { api, navigate } = useApplication();
  const queryClient = useQueryClient();
  const [revalidating, setRevalidating] = useState(false);
  const baseline = useRef<Identity | null>(null);
  const privateContent = useRef<HTMLDivElement>(null);
  // This bootstrap query belongs to the per-document QueryClient. Private
  // resource queries below include the verified user and public session ID.
  const identity = useQuery({
    queryKey: ['principal', 'current-document'],
    queryFn: async ({ signal }) => {
      try {
        const current = await api.get<Identity>('/me', signal);
        if (!current.id || !current.publicSessionId || !current.email || !current.displayName)
          throw new ApiError(502, 'INVALID_IDENTITY');
        if (
          baseline.current &&
          (baseline.current.id !== current.id ||
            baseline.current.publicSessionId !== current.publicSessionId)
        ) {
          navigate('/account');
          throw new DOMException('Principal changed', 'AbortError');
        }
        baseline.current = current;
        return current;
      } catch (error) {
        if (error instanceof ApiError && [401, 403].includes(error.status)) navigate('/login');
        throw error;
      }
    },
  });
  const refetch = identity.refetch;

  useEffect(() => {
    const revalidate = () => {
      if (privateContent.current) privateContent.current.hidden = true;
      setRevalidating(true);
      api.cancelAll();
      // Wait until the cancelled query has settled. Refetching while an initial
      // query is pending can otherwise join that same aborted promise.
      void queryClient
        .cancelQueries({ queryKey: ['principal', 'current-document'], exact: true })
        .then(() => refetch({ cancelRefetch: true }))
        .finally(() => setRevalidating(false));
    };
    const visible = () => {
      if (document.visibilityState === 'visible') revalidate();
    };
    const pageShow = () => {
      revalidate();
    };
    const pageHide = () => {
      if (privateContent.current) privateContent.current.hidden = true;
      api.cancelAll();
    };
    window.addEventListener('focus', pageShow);
    window.addEventListener('pageshow', pageShow);
    window.addEventListener('pagehide', pageHide);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', pageShow);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('pagehide', pageHide);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [api, queryClient, refetch]);

  const checking = revalidating || identity.isFetching || !identity.data || identity.isError;

  return (
    <>
      {checking ? (
        <main className="account-loading">
          {identity.isError ? (
            <>
              <FormMessage error>
                We couldn’t verify your session. Your account information is hidden.
              </FormMessage>
              <button className="secondary-button" onClick={() => void refetch()}>
                Try again
              </button>
            </>
          ) : (
            <p role="status">Checking your session…</p>
          )}
        </main>
      ) : null}
      <div data-private-content ref={privateContent} hidden={checking}>
        {identity.data && !checking ? (
          <IdentityContext.Provider value={identity.data}>{children}</IdentityContext.Provider>
        ) : null}
      </div>
    </>
  );
}

const reauthSchema = z.object({ password: z.string().min(1, 'Enter your password.').max(128) });

function ReauthenticationForm() {
  const { api } = useApplication();
  const [failure, setFailure] = useState('');
  const [complete, setComplete] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(reauthSchema) });
  const submit = handleSubmit(async (body) => {
    setFailure('');
    setComplete(false);
    try {
      await api.mutate('/auth/reauth', 'POST', body);
      reset();
      setComplete(true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    }
  });
  return (
    <form onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="reauth-password"
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
        {...register('password')}
        error={errors.password?.message}
      />
      {failure ? <FormMessage error>{failure}</FormMessage> : null}
      {complete ? <FormMessage>Identity confirmed for sensitive actions.</FormMessage> : null}
      <button className="secondary-button" disabled={isSubmitting}>
        {isSubmitting ? 'Confirming…' : 'Confirm password'}
      </button>
    </form>
  );
}

export function AccountPanel() {
  const identity = useIdentity();
  const { api, navigate } = useApplication();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState('');
  const [failure, setFailure] = useState('');
  const sessions = useQuery({
    queryKey: ['sessions', identity.id, identity.publicSessionId],
    queryFn: ({ signal }) => api.get<{ items: SessionInfo[] }>('/auth/sessions', signal),
  });

  const logout = async (all: boolean) => {
    if (pending) return;
    setPending(all ? 'all' : 'current');
    setFailure('');
    try {
      await api.mutate(all ? '/auth/logout-all' : '/auth/logout', 'POST', {});
      navigate('/login', true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    } finally {
      setPending('');
    }
  };
  const revoke = async (session: SessionInfo) => {
    if (pending) return;
    setPending(session.id);
    setFailure('');
    try {
      await api.mutate(`/auth/sessions/${session.id}`, 'DELETE', {});
      if (session.current) navigate('/login', true);
      else
        await queryClient.invalidateQueries({
          queryKey: ['sessions', identity.id, identity.publicSessionId],
        });
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    } finally {
      setPending('');
    }
  };

  return (
    <main className="account-shell">
      <header className="account-header">
        <a className="wordmark" href="/">
          Workspace<span aria-hidden="true">↗</span>
        </a>
        <nav className="workspace-nav" aria-label="Workspace navigation">
          <LocalLink href="/organizations">Organizations</LocalLink>
          <LocalLink href="/account" aria-current="page">
            Account
          </LocalLink>
        </nav>
        <button
          className="secondary-button"
          disabled={Boolean(pending)}
          onClick={() => void logout(false)}
        >
          Sign out
        </button>
      </header>
      <p className="eyebrow">PERSONAL SETTINGS</p>
      <h1>Your account</h1>
      <p className="auth-description">Your identity and the browsers signed in to your account.</p>
      {failure ? <FormMessage error>{failure}</FormMessage> : null}
      <div className="account-grid">
        <section className="settings-card" aria-labelledby="profile-title">
          <h2 id="profile-title">Profile</h2>
          <dl className="profile-details">
            <dt>Display name</dt>
            <dd>{identity.displayName}</dd>
            <dt>Email</dt>
            <dd>{identity.email}</dd>
          </dl>
          <p className="field-help">Email changes are unavailable in this version.</p>
        </section>
        <section className="settings-card" aria-labelledby="confirm-title">
          <h2 id="confirm-title">Confirm your identity</h2>
          <p className="field-help">Sensitive actions require a recent password confirmation.</p>
          <ReauthenticationForm />
        </section>
      </div>
      <section className="settings-card sessions-card" aria-labelledby="sessions-title">
        <div className="section-heading">
          <div>
            <h2 id="sessions-title">Active sessions</h2>
            <p className="field-help">Revoke a browser you no longer use.</p>
          </div>
          <button
            className="secondary-button danger-button"
            disabled={Boolean(pending)}
            onClick={() => void logout(true)}
          >
            Sign out all sessions
          </button>
        </div>
        {sessions.isPending ? (
          <p role="status">Loading sessions…</p>
        ) : sessions.isError ? (
          <>
            <FormMessage error>We couldn’t load your sessions.</FormMessage>
            <button className="secondary-button" onClick={() => void sessions.refetch()}>
              Reload sessions
            </button>
          </>
        ) : sessions.data.items.length === 0 ? (
          <p>No active sessions found.</p>
        ) : (
          <ul className="session-list">
            {sessions.data.items.map((session) => (
              <li key={session.id}>
                <div>
                  <strong>{session.current ? 'This browser' : 'Another browser'}</strong>
                  <p>
                    Created {new Date(session.createdAt).toLocaleString('en-GB')} · Last active{' '}
                    {new Date(session.lastSeenAt).toLocaleString('en-GB')}
                  </p>
                </div>
                <button
                  className="secondary-button"
                  disabled={Boolean(pending)}
                  onClick={() => void revoke(session)}
                >
                  {session.current ? 'Sign out this browser' : 'Revoke session'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
