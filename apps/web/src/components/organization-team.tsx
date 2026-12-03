'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Team, TeamMember, Member } from '../client/organization-types';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { FormField } from './auth-page';
import {
  canManage,
  ConfirmAction,
  LoadingResource,
  MutationNotice,
  ResourceError,
  useOrganization,
  useScopeKey,
} from './organization-common';
import { OrganizationNavigation, WorkspaceShell } from './workspace-navigation';

const nameSchema = z.object({ name: z.string().trim().min(1, 'Enter a team name.') });

function RenameTeamForm({
  organizationId,
  team,
  reload,
}: {
  organizationId: string;
  team: Team;
  reload: () => unknown;
}) {
  const { api } = useApplication();
  const [failure, setFailure] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(nameSchema), defaultValues: { name: team.name } });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    try {
      await api.mutate(`/organizations/${organizationId}/teams/${team.id}`, 'PATCH', body, {
        ifMatch: team.version,
      });
      await reload();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="team-name"
        label="Team name"
        required
        {...register('name')}
        error={errors.name?.message}
      />
      {failure ? <MutationNotice error={failure} reload={reload} /> : null}
      <button className="secondary-button" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save team'}
      </button>
    </form>
  );
}

function AddTeamMember({
  organizationId,
  teamId,
  candidates,
  reload,
}: {
  organizationId: string;
  teamId: string;
  candidates: Member[];
  reload: () => unknown;
}) {
  const { api } = useApplication();
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const add = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.mutate(`/organizations/${organizationId}/teams/${teamId}/members`, 'POST', {
        userId: selected,
      });
      setSelected('');
      await reload();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      {candidates.length === 0 ? (
        <p className="field-help">All available organization members are already on this team.</p>
      ) : (
        <>
          <div className="form-field">
            <label htmlFor="team-member-to-add">Member to add</label>
            <select
              id="team-member-to-add"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              disabled={busy}
            >
              <option value="">Choose a member</option>
              {candidates.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.displayName}
                </option>
              ))}
            </select>
          </div>
          <button
            className="secondary-button"
            disabled={!selected || busy}
            onClick={() => void add()}
          >
            {busy ? 'Adding…' : 'Add member'}
          </button>
        </>
      )}
      {failure ? <MutationNotice error={failure} /> : null}
    </div>
  );
}

export function OrganizationTeamPage({
  organizationId,
  teamId,
}: {
  organizationId: string;
  teamId: string;
}) {
  const { api } = useApplication();
  const organization = useOrganization(organizationId);
  const teamKey = useScopeKey(organizationId, 'team', teamId);
  const rosterKey = useScopeKey(organizationId, 'team-members', teamId);
  const membersKey = useScopeKey(organizationId, 'members');
  const team = useQuery({
    queryKey: teamKey,
    queryFn: ({ signal }) =>
      api.get<Team>(`/organizations/${organizationId}/teams/${teamId}`, signal),
  });
  const roster = useQuery({
    queryKey: rosterKey,
    queryFn: ({ signal }) =>
      api.get<{ items: TeamMember[] }>(
        `/organizations/${organizationId}/teams/${teamId}/members`,
        signal,
      ),
  });
  const members = useQuery({
    queryKey: membersKey,
    queryFn: ({ signal }) =>
      api.get<{ items: Member[] }>(`/organizations/${organizationId}/members`, signal),
    enabled: Boolean(organization.data && canManage(organization.data.role)),
  });
  return (
    <WorkspaceShell organizationId={organizationId}>
      {organization.isPending || team.isPending ? (
        <LoadingResource label="team" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : team.isError ? (
        <ResourceError error={team.error} retry={team.refetch} />
      ) : (
        <>
          <div className="page-heading">
            <div>
              <p className="eyebrow">{organization.data.name} / TEAM</p>
              <h1>{team.data.name}</h1>
              <p className="auth-description">People who share access to this team.</p>
            </div>
            {team.data.archivedAt ? (
              <span className="archived-badge">Archived</span>
            ) : (
              <span className="active-badge">Active</span>
            )}
          </div>
          <OrganizationNavigation organizationId={organizationId} current="team" />
          {team.data.archivedAt ? (
            <p className="readonly-notice">This team is archived and read-only.</p>
          ) : null}
          <div className="workspace-columns">
            <section className="settings-card" aria-labelledby="team-members-title">
              <h2 id="team-members-title">Team members</h2>
              {roster.isPending ? (
                <LoadingResource label="team members" />
              ) : roster.isError ? (
                <ResourceError error={roster.error} retry={roster.refetch} />
              ) : roster.data.items.length === 0 ? (
                <p>No members on this team yet.</p>
              ) : (
                <ul className="member-list">
                  {roster.data.items.map((member) => (
                    <li key={member.userId}>
                      <strong>{member.displayName}</strong>
                      {canManage(organization.data.role) && !team.data.archivedAt ? (
                        <ConfirmAction
                          label={`Remove ${member.displayName} from team`}
                          title="Remove this team member?"
                          action={async () => {
                            await api.mutate(
                              `/organizations/${organizationId}/teams/${teamId}/members/${member.userId}`,
                              'DELETE',
                              {},
                            );
                            await roster.refetch();
                          }}
                        >
                          <span>
                            {member.displayName} will lose this team’s access, while remaining in
                            the organization.
                          </span>
                        </ConfirmAction>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {canManage(organization.data.role) && !team.data.archivedAt ? (
              <section className="settings-card" aria-labelledby="add-member-title">
                <h2 id="add-member-title">Add an organization member</h2>
                {members.isPending || roster.isPending ? (
                  <LoadingResource label="available members" />
                ) : members.isError ? (
                  <ResourceError error={members.error} retry={members.refetch} />
                ) : roster.data ? (
                  <AddTeamMember
                    organizationId={organizationId}
                    teamId={teamId}
                    candidates={members.data.items.filter(
                      (member) =>
                        !roster.data.items.some((current) => current.userId === member.userId),
                    )}
                    reload={roster.refetch}
                  />
                ) : null}
              </section>
            ) : null}
          </div>
          {canManage(organization.data.role) ? (
            <section
              className="settings-card organization-settings"
              aria-labelledby="team-settings-title"
            >
              <h2 id="team-settings-title">Team settings</h2>
              {!team.data.archivedAt ? (
                <RenameTeamForm
                  key={team.data.version}
                  organizationId={organizationId}
                  team={team.data}
                  reload={team.refetch}
                />
              ) : null}
              <div className="lifecycle-action">
                {team.data.archivedAt ? (
                  <ConfirmAction
                    key="restore"
                    label="Restore team"
                    title="Restore this team?"
                    reload={team.refetch}
                    action={async () => {
                      await api.mutate(
                        `/organizations/${organizationId}/teams/${teamId}/restore`,
                        'POST',
                        {},
                        { ifMatch: team.data.version },
                      );
                      await team.refetch();
                    }}
                  >
                    <span>This team will count toward your active-team limit again.</span>
                  </ConfirmAction>
                ) : (
                  <ConfirmAction
                    key="archive"
                    label="Archive team"
                    title="Archive this team?"
                    reload={team.refetch}
                    action={async () => {
                      await api.mutate(
                        `/organizations/${organizationId}/teams/${teamId}/archive`,
                        'POST',
                        {},
                        { ifMatch: team.data.version },
                      );
                      await team.refetch();
                    }}
                  >
                    <span>
                      This team becomes read-only. You can restore it later if the active-team limit
                      allows it.
                    </span>
                  </ConfirmAction>
                )}
              </div>
            </section>
          ) : null}
        </>
      )}
    </WorkspaceShell>
  );
}
