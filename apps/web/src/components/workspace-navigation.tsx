'use client';

import { useQuery } from '@tanstack/react-query';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import type { OrganizationSummary } from '../client/organization-types';
import { useApplication, type LocalNavigationTarget } from './application-provider';
import { useIdentity } from '../client/identity-context';

export function LocalLink({
  href,
  children,
  ...rest
}: Omit<ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> & {
  href: LocalNavigationTarget;
  children: ReactNode;
}) {
  const { navigate } = useApplication();
  return (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          rest.target
        )
          return;
        event.preventDefault();
        navigate(href, false);
      }}
    >
      {children}
    </a>
  );
}

export function useOrganizationDirectory() {
  const { api } = useApplication();
  const identity = useIdentity();
  return useQuery({
    queryKey: ['organizations', identity.id, identity.publicSessionId],
    queryFn: ({ signal }) => api.get<{ items: OrganizationSummary[] }>('/me/organizations', signal),
  });
}

export function WorkspaceShell({
  organizationId,
  children,
}: {
  organizationId?: string;
  children: ReactNode;
}) {
  const identity = useIdentity();
  const { navigate } = useApplication();
  const directory = useOrganizationDirectory();
  return (
    <main className="workspace-shell">
      <header className="workspace-header">
        <a className="wordmark" href="/">
          Workspace<span aria-hidden="true">↗</span>
        </a>
        <nav className="workspace-nav" aria-label="Workspace navigation">
          <LocalLink href="/organizations">Organizations</LocalLink>
          <LocalLink href="/account">Account</LocalLink>
        </nav>
        <span className="identity-label">{identity.displayName}</span>
      </header>
      {organizationId && directory.data?.items.length ? (
        <div className="workspace-switcher">
          <label htmlFor="organization-switch">Switch organization</label>
          <select
            id="organization-switch"
            value={organizationId}
            onChange={(event) => navigate(`/organizations/${event.target.value}`, false)}
          >
            {directory.data.items.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {children}
    </main>
  );
}

export function OrganizationNavigation({
  organizationId,
  current,
}: {
  organizationId: string;
  current:
    | 'overview'
    | 'members'
    | 'team'
    | 'projects'
    | 'tasks'
    | 'billing'
    | 'dashboard'
    | 'admin'
    | 'audit';
}) {
  const directory = useOrganizationDirectory();
  const role = directory.data?.items.find(
    (organization) => organization.id === organizationId,
  )?.role;
  const admin = role === 'OWNER' || role === 'ADMIN';
  return (
    <nav className="organization-nav" aria-label="Organization navigation">
      <LocalLink
        href={`/organizations/${organizationId}/dashboard`}
        aria-current={current === 'dashboard' ? 'page' : undefined}
      >
        My dashboard
      </LocalLink>
      <LocalLink
        href={`/organizations/${organizationId}`}
        aria-current={current === 'overview' ? 'page' : undefined}
      >
        Overview & teams
      </LocalLink>
      <LocalLink
        href={`/organizations/${organizationId}/members`}
        aria-current={current === 'members' ? 'page' : undefined}
      >
        Members & invitations
      </LocalLink>
      <LocalLink
        href={`/organizations/${organizationId}/projects`}
        aria-current={current === 'projects' ? 'page' : undefined}
      >
        Projects
      </LocalLink>
      <LocalLink
        href={`/organizations/${organizationId}/tasks`}
        aria-current={current === 'tasks' ? 'page' : undefined}
      >
        Tasks
      </LocalLink>
      <LocalLink
        href={`/organizations/${organizationId}/billing`}
        aria-current={current === 'billing' ? 'page' : undefined}
      >
        Billing
      </LocalLink>
      {admin ? (
        <>
          <LocalLink
            href={`/organizations/${organizationId}/admin`}
            aria-current={current === 'admin' ? 'page' : undefined}
          >
            Administration
          </LocalLink>
          <LocalLink
            href={`/organizations/${organizationId}/audit`}
            aria-current={current === 'audit' ? 'page' : undefined}
          >
            Audit log
          </LocalLink>
        </>
      ) : null}
    </nav>
  );
}
