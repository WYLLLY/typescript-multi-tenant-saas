'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  Member,
  Invitation,
  Organization,
  OrganizationRole,
} from '../client/organization-types';
import { useIdentity } from '../client/identity-context';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import {
  canManage,
  ConfirmAction,
  LoadingResource,
  MutationNotice,
  ResourceError,
  RoleBadge,
  useOrganization,
  useScopeKey,
} from './organization-common';
import { InvitationForm } from './organization-forms';
import { OrganizationNavigation, WorkspaceShell } from './workspace-navigation';

function MemberRoleEditor({
  organization,
  member,
  reload,
}: {
  organization: Organization;
  member: Member;
  reload: () => unknown;
}) {
  const { api } = useApplication();
  const [role, setRole] = useState(member.role);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await api.mutate(
        `/organizations/${organization.id}/members/${member.userId}`,
        'PATCH',
        { role },
        { ifMatch: member.version },
      );
      await reload();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="member-role-editor">
      <label className="visually-hidden" htmlFor={`role-${member.userId}`}>
        Role for {member.displayName}
      </label>
      <select
        id={`role-${member.userId}`}
        value={role}
        onChange={(event) => setRole(event.target.value as OrganizationRole)}
        disabled={busy}
      >
        {organization.role === 'OWNER' ? <option value="ADMIN">Admin</option> : null}
        <option value="MEMBER">Member</option>
        <option value="VIEWER">Viewer</option>
      </select>
      <button
        className="secondary-button"
        disabled={busy || role === member.role}
        onClick={() => void save()}
        aria-label={`Save role for ${member.displayName}`}
      >
        {busy ? 'Saving…' : 'Save role'}
      </button>
      {failure ? <MutationNotice error={failure} reload={reload} /> : null}
    </div>
  );
}

function OwnershipTransfer({
  organization,
  members,
  reload,
}: {
  organization: Organization;
  members: Member[];
  reload: () => unknown;
}) {
  const { api, navigate } = useApplication();
  const [selected, setSelected] = useState('');
  const candidates = members.filter((member) => member.userId !== organization.ownerUserId);
  return (
    <section className="settings-card organization-settings" aria-labelledby="ownership-title">
      <h2 id="ownership-title">Organization ownership</h2>
      <p className="field-help">
        Transfer ownership to an existing member. You will become an admin.{' '}
        <a href="/account" target="_blank" rel="noopener noreferrer">
          Confirm your password in Account
        </a>{' '}
        before continuing.
      </p>
      {candidates.length === 0 ? (
        <p>Add another member before transferring ownership.</p>
      ) : (
        <>
          <div className="form-field">
            <label htmlFor="new-owner">New owner</label>
            <select
              id="new-owner"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Choose a member</option>
              {candidates.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.displayName}
                </option>
              ))}
            </select>
          </div>
          <ConfirmAction
            label="Transfer ownership"
            title="Transfer organization ownership?"
            disabled={!selected}
            reload={reload}
            action={async () => {
              await api.mutate(
                `/organizations/${organization.id}/ownership-transfer`,
                'POST',
                { userId: selected },
                { ifMatch: organization.version },
              );
              navigate(`/organizations/${organization.id}`, false);
            }}
          >
            <span>
              The selected member will become the only owner. Your role will change to admin.
            </span>
          </ConfirmAction>
        </>
      )}
    </section>
  );
}

export function OrganizationMembersPage({ organizationId }: { organizationId: string }) {
  const { api, navigate } = useApplication();
  const identity = useIdentity();
  const organization = useOrganization(organizationId);
  const membersKey = useScopeKey(organizationId, 'members');
  const invitationKey = useScopeKey(organizationId, 'invitations');
  const members = useQuery({
    queryKey: membersKey,
    queryFn: ({ signal }) =>
      api.get<{ items: Member[] }>(`/organizations/${organizationId}/members`, signal),
    enabled: Boolean(organization.data),
  });
  const invitations = useQuery({
    queryKey: invitationKey,
    queryFn: ({ signal }) =>
      api.get<{ items: Invitation[] }>(`/organizations/${organizationId}/invitations`, signal),
    enabled: Boolean(organization.data && canManage(organization.data.role)),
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
              <p className="eyebrow">{organization.data.name}</p>
              <h1>Members & invitations</h1>
              <p className="auth-description">
                Manage who belongs to this organization and what they can do.
              </p>
            </div>
            <RoleBadge role={organization.data.role} />
          </div>
          <OrganizationNavigation organizationId={organizationId} current="members" />
          <div className="workspace-columns">
            <section aria-labelledby="members-title">
              <h2 id="members-title">Members</h2>
              {members.isPending ? (
                <LoadingResource label="members" />
              ) : members.isError ? (
                <ResourceError error={members.error} retry={members.refetch} />
              ) : (
                <ul className="member-list">
                  {members.data.items.map((member) => {
                    const editable =
                      organization.data.role === 'OWNER'
                        ? member.role !== 'OWNER'
                        : organization.data.role === 'ADMIN' &&
                          ['MEMBER', 'VIEWER'].includes(member.role);
                    return (
                      <li key={member.userId}>
                        <div className="member-summary">
                          <strong>
                            {member.displayName}
                            {member.userId === identity.id ? ' (you)' : ''}
                          </strong>
                          {member.email ? <span>{member.email}</span> : null}
                          <RoleBadge role={member.role} />
                        </div>
                        {editable ? (
                          <div className="member-actions">
                            <MemberRoleEditor
                              key={`${member.userId}-${member.version}`}
                              organization={organization.data}
                              member={member}
                              reload={members.refetch}
                            />
                            {member.userId !== identity.id ? (
                              <ConfirmAction
                                label={`Remove ${member.displayName}`}
                                title="Remove this member?"
                                action={async () => {
                                  await api.mutate(
                                    `/organizations/${organizationId}/members/${member.userId}`,
                                    'DELETE',
                                    {},
                                  );
                                  await members.refetch();
                                }}
                              >
                                <span>
                                  {member.displayName} will lose access to this organization and its
                                  teams.
                                </span>
                              </ConfirmAction>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            {canManage(organization.data.role) ? (
              <section className="settings-card" aria-labelledby="invite-title">
                <h2 id="invite-title">Invite a member</h2>
                <InvitationForm
                  organizationId={organizationId}
                  role={organization.data.role}
                  created={invitations.refetch}
                />
              </section>
            ) : (
              <aside className="settings-card">
                <h2>Membership access</h2>
                <p className="field-help">
                  Invitations and role changes are managed by the organization’s owner and admins.
                </p>
              </aside>
            )}
          </div>
          {canManage(organization.data.role) ? (
            <section
              className="settings-card organization-settings"
              aria-labelledby="invitations-title"
            >
              <h2 id="invitations-title">Invitations</h2>
              {invitations.isPending ? (
                <LoadingResource label="invitations" />
              ) : invitations.isError ? (
                <ResourceError error={invitations.error} retry={invitations.refetch} />
              ) : invitations.data.items.length === 0 ? (
                <p>No invitations yet.</p>
              ) : (
                <ul className="invitation-list">
                  {invitations.data.items.map((invitation) => (
                    <li key={invitation.id}>
                      <div>
                        <strong>{invitation.email}</strong>
                        <p>
                          <RoleBadge role={invitation.role} /> · {invitation.status.toLowerCase()} ·
                          Expires {new Date(invitation.expiresAt).toLocaleDateString('en-GB')}
                        </p>
                      </div>
                      {invitation.status === 'PENDING' ? (
                        <ConfirmAction
                          label={`Revoke invitation for ${invitation.email}`}
                          title="Revoke this invitation?"
                          action={async () => {
                            await api.mutate(
                              `/organizations/${organizationId}/invitations/${invitation.id}`,
                              'DELETE',
                              {},
                            );
                            await invitations.refetch();
                          }}
                        >
                          <span>
                            This link will no longer let the recipient join the organization.
                          </span>
                        </ConfirmAction>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
          {organization.data.role === 'OWNER' && members.data ? (
            <OwnershipTransfer
              organization={organization.data}
              members={members.data.items}
              reload={organization.refetch}
            />
          ) : null}
          {organization.data.role !== 'OWNER' ? (
            <section className="settings-card organization-settings">
              <h2>Leave this organization</h2>
              <p className="field-help">
                Your account remains active, but organization and team access will be removed.
              </p>
              <ConfirmAction
                label="Leave organization"
                title="Leave this organization?"
                action={async () => {
                  await api.mutate(
                    `/organizations/${organizationId}/members/${identity.id}`,
                    'DELETE',
                    {},
                  );
                  navigate('/organizations', false);
                }}
              >
                <span>You will need a new invitation to join again.</span>
              </ConfirmAction>
            </section>
          ) : null}
        </>
      )}
    </WorkspaceShell>
  );
}
