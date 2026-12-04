'use client';

import { useQuery } from '@tanstack/react-query';
import type { Team } from '../client/organization-types';
import { useApplication } from './application-provider';
import {
  canManage,
  LoadingResource,
  ResourceError,
  RoleBadge,
  useOrganization,
  useScopeKey,
} from './organization-common';
import {
  CreateOrganizationForm,
  CreateTeamForm,
  RenameOrganizationForm,
} from './organization-forms';
import {
  LocalLink,
  OrganizationNavigation,
  useOrganizationDirectory,
  WorkspaceShell,
} from './workspace-navigation';

export function OrganizationsPage() {
  const directory = useOrganizationDirectory();
  return (
    <WorkspaceShell>
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR WORKSPACES</p>
          <h1>Organizations</h1>
          <p className="auth-description">
            Choose where you want to work, or create a separate space for a team.
          </p>
        </div>
        <span className="plan-badge">Organization workspaces</span>
      </div>
      <div className="workspace-columns">
        <section aria-labelledby="organizations-list-title">
          <h2 id="organizations-list-title">Your organizations</h2>
          {directory.isPending ? (
            <LoadingResource label="organizations" />
          ) : directory.isError ? (
            <ResourceError error={directory.error} retry={directory.refetch} />
          ) : directory.data.items.length === 0 ? (
            <div className="empty-card">
              <h3>No organizations yet.</h3>
              <p>Create your first organization, or open an invitation from your email.</p>
            </div>
          ) : (
            <ul className="organization-list">
              {directory.data.items.map((organization) => (
                <li key={organization.id}>
                  <LocalLink
                    className="organization-card"
                    href={`/organizations/${organization.id}`}
                  >
                    <span className="organization-avatar" aria-hidden="true">
                      {organization.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="organization-card-main">
                      <strong>{organization.name}</strong>
                      <span>{organization.slug}</span>
                    </span>
                    <RoleBadge role={organization.role} />
                    <span aria-hidden="true">↗</span>
                  </LocalLink>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="settings-card" aria-labelledby="create-organization-title">
          <h2 id="create-organization-title">Create an organization</h2>
          <p className="field-help">Keep teams and membership separate from other organizations.</p>
          <CreateOrganizationForm />
        </section>
      </div>
    </WorkspaceShell>
  );
}

export function OrganizationOverview({ organizationId }: { organizationId: string }) {
  const { api } = useApplication();
  const organization = useOrganization(organizationId);
  const teamsKey = useScopeKey(organizationId, 'teams');
  const teams = useQuery({
    queryKey: teamsKey,
    queryFn: ({ signal }) =>
      api.get<{ items: Team[] }>(`/organizations/${organizationId}/teams`, signal),
  });
  return (
    <WorkspaceShell organizationId={organizationId}>
      {organization.isPending ? (
        <LoadingResource label="organization" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : (
        <>
          <div className="page-heading">
            <div>
              <p className="eyebrow">ORGANIZATION</p>
              <h1>{organization.data.name}</h1>
              <p className="auth-description">Teams organize access within this workspace.</p>
            </div>
            <RoleBadge role={organization.data.role} />
          </div>
          <OrganizationNavigation organizationId={organizationId} current="overview" />
          <div className="workspace-columns">
            <section aria-labelledby="teams-title">
              <div className="section-heading">
                <h2 id="teams-title">Teams</h2>
                <LocalLink className="plan-badge" href={`/organizations/${organizationId}/billing`}>
                  View plan limits
                </LocalLink>
              </div>
              {teams.isPending ? (
                <LoadingResource label="teams" />
              ) : teams.isError ? (
                <ResourceError error={teams.error} retry={teams.refetch} />
              ) : teams.data.items.length === 0 ? (
                <div className="empty-card">
                  <h3>No teams yet.</h3>
                  <p>
                    {canManage(organization.data.role)
                      ? 'Create a team, then add people from your organization.'
                      : 'An administrator can create a team and add you.'}
                  </p>
                </div>
              ) : (
                <ul className="organization-list">
                  {teams.data.items.map((team) => (
                    <li key={team.id}>
                      <LocalLink
                        href={`/organizations/${organizationId}/teams/${team.id}`}
                        className="organization-card"
                      >
                        <span className="organization-avatar" aria-hidden="true">
                          {team.name.slice(0, 1).toUpperCase()}
                        </span>
                        <strong className="organization-card-main">{team.name}</strong>
                        {team.archivedAt ? (
                          <span className="archived-badge">Archived</span>
                        ) : (
                          <span className="active-badge">Active</span>
                        )}
                        <span aria-hidden="true">↗</span>
                      </LocalLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {canManage(organization.data.role) ? (
              <section className="settings-card" aria-labelledby="create-team-title">
                <h2 id="create-team-title">Create a team</h2>
                <p className="field-help">A team stays within this organization.</p>
                <CreateTeamForm organizationId={organizationId} created={teams.refetch} />
              </section>
            ) : (
              <aside className="settings-card">
                <h2>Your access</h2>
                <p className="field-help">
                  You can view this organization. Team changes are managed by its owner and admins.
                </p>
              </aside>
            )}
          </div>
          {canManage(organization.data.role) ? (
            <section
              className="settings-card organization-settings"
              aria-labelledby="organization-settings-title"
            >
              <h2 id="organization-settings-title">Organization settings</h2>
              <RenameOrganizationForm
                key={organization.data.version}
                organization={organization.data}
                reload={organization.refetch}
              />
            </section>
          ) : null}
        </>
      )}
    </WorkspaceShell>
  );
}
