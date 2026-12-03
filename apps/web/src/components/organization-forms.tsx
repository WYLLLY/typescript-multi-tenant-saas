'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type {
  Invitation,
  Organization,
  OrganizationRole,
  Team,
} from '../client/organization-types';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { FormField, FormMessage } from './auth-page';
import { MutationNotice, useIdempotentCreate } from './organization-common';

const nameSchema = z.object({ name: z.string().trim().min(1, 'Enter a name.') });
const organizationSchema = nameSchema.extend({
  slug: z
    .string()
    .trim()
    .min(1, 'Enter an organization slug.')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens.'),
});
const invitationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254).toLowerCase(),
  role: z.enum(['ADMIN', 'MEMBER', 'VIEWER']),
});

export function CreateOrganizationForm() {
  const { navigate } = useApplication();
  const create = useIdempotentCreate();
  const [failure, setFailure] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(organizationSchema) });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    try {
      const result = await create<Organization>('/organizations', body);
      navigate(`/organizations/${result.id}`, false);
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="new-organization-name"
        label="Organization name"
        autoComplete="organization"
        required
        {...register('name')}
        error={errors.name?.message}
      />
      <FormField
        id="new-organization-slug"
        label="Organization slug"
        autoCapitalize="none"
        autoCorrect="off"
        required
        help="A short identifier using lowercase letters, numbers and hyphens."
        {...register('slug')}
        error={errors.slug?.message}
      />
      {failure ? <MutationNotice error={failure} /> : null}
      <button className="primary-button compact-button" disabled={isSubmitting}>
        {isSubmitting ? 'Creating…' : 'Create organization'}
      </button>
    </form>
  );
}

export function CreateTeamForm({
  organizationId,
  created,
}: {
  organizationId: string;
  created: () => unknown;
}) {
  const create = useIdempotentCreate();
  const [failure, setFailure] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(nameSchema) });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    try {
      await create<Team>(`/organizations/${organizationId}/teams`, body);
      reset();
      await created();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="new-team-name"
        label="Team name"
        required
        {...register('name')}
        error={errors.name?.message}
      />
      {failure ? <MutationNotice error={failure} /> : null}
      <button className="primary-button compact-button" disabled={isSubmitting}>
        {isSubmitting ? 'Creating…' : 'Create team'}
      </button>
    </form>
  );
}

export function RenameOrganizationForm({
  organization,
  reload,
}: {
  organization: Organization;
  reload: () => unknown;
}) {
  const { api } = useApplication();
  const [failure, setFailure] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(nameSchema), defaultValues: { name: organization.name } });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    setSaved(false);
    try {
      await api.mutate(`/organizations/${organization.id}`, 'PATCH', body, {
        ifMatch: organization.version,
      });
      setSaved(true);
      await reload();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="organization-name"
        label="Organization name"
        required
        {...register('name')}
        error={errors.name?.message}
      />
      <p className="field-help">
        Organization slug: <span className="monospace">{organization.slug}</span>
      </p>
      {failure ? <MutationNotice error={failure} reload={reload} /> : null}
      {saved ? <FormMessage>Organization updated.</FormMessage> : null}
      <button className="secondary-button" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save organization'}
      </button>
    </form>
  );
}

export function InvitationForm({
  organizationId,
  role,
  created,
}: {
  organizationId: string;
  role: OrganizationRole;
  created: () => unknown;
}) {
  const create = useIdempotentCreate();
  const [failure, setFailure] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof invitationSchema>>({
    resolver: zodResolver(invitationSchema),
    defaultValues: { email: '', role: 'MEMBER' },
  });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    setSaved(false);
    try {
      await create<Invitation>(`/organizations/${organizationId}/invitations`, body);
      reset();
      setSaved(true);
      await created();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="invitation-email"
        label="Invitation email"
        type="email"
        autoComplete="email"
        required
        {...register('email')}
        error={errors.email?.message}
      />
      <div className="form-field">
        <label htmlFor="invitation-role">Invitation role</label>
        <select id="invitation-role" {...register('role')}>
          {role === 'OWNER' ? <option value="ADMIN">Admin</option> : null}
          <option value="MEMBER">Member</option>
          <option value="VIEWER">Viewer</option>
        </select>
      </div>
      <p className="field-help">
        Pending invitations count toward the member limit. Team access is assigned after the person
        joins.
      </p>
      {failure ? <MutationNotice error={failure} /> : null}
      {saved ? (
        <FormMessage>Invitation created. The email may take a moment to arrive.</FormMessage>
      ) : null}
      <button className="primary-button compact-button" disabled={isSubmitting}>
        {isSubmitting ? 'Sending…' : 'Send invitation'}
      </button>
    </form>
  );
}
