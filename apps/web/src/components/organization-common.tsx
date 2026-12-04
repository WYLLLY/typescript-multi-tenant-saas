'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, formError } from '../client/api';
import type { Organization, OrganizationRole } from '../client/organization-types';
import { useApplication } from './application-provider';
import { FormMessage } from './auth-page';
import { useIdentity } from '../client/identity-context';

export function useOrganization(organizationId: string) {
  const { api } = useApplication();
  const identity = useIdentity();
  const key = ['organization', identity.id, identity.publicSessionId, organizationId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<Organization>(`/organizations/${organizationId}`, signal),
  });
  return { ...query, key };
}

export function useScopeKey(organizationId: string, resource: string, id?: string) {
  const identity = useIdentity();
  return [resource, identity.id, identity.publicSessionId, organizationId, ...(id ? [id] : [])];
}

/** Ergonomic controls only. Nest still authorizes every object and operation. */
export function canManage(role: OrganizationRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function RoleBadge({ role }: { role: OrganizationRole }) {
  return <span className="role-badge">{role[0] + role.slice(1).toLowerCase()}</span>;
}

export function organizationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.code === 'BILLING_STALE')
      return 'Billing status needs to be refreshed before adding or restoring resources. Existing work is preserved.';
    if (error.status === 412)
      return 'This item changed. Reload the latest version before trying again.';
    if (error.status === 428)
      return 'A current version is required. Reload the latest version before trying again.';
    if (error.status === 409 && error.code.includes('QUOTA'))
      return 'Your current plan limit has been reached. Existing data is preserved; remove unused allocations before trying again.';
    if (error.status === 409)
      return 'This action conflicts with the current organization state. Refresh before trying again.';
    if (error.status === 403 && error.code.includes('REAUTH'))
      return 'Confirm your password in Account before retrying this sensitive action.';
    if (error.status === 403) return 'You do not have permission to perform this action.';
    if (error.status === 404) return 'This workspace or resource is not available to your account.';
    if (error.status === 401) return 'Your session is no longer available. Sign in again.';
  }
  return formError(error);
}

export function MutationNotice({ error, reload }: { error: unknown; reload?: () => unknown }) {
  return (
    <>
      <FormMessage error>{organizationError(error)}</FormMessage>
      {error instanceof ApiError && [412, 428].includes(error.status) && reload ? (
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            void reload();
          }}
        >
          Reload latest
        </button>
      ) : null}
    </>
  );
}

export function LoadingResource({ label }: { label: string }) {
  return (
    <p role="status" className="resource-loading">
      Loading {label}…
    </p>
  );
}

export function ResourceError({ error, retry }: { error: unknown; retry: () => unknown }) {
  return (
    <div className="resource-error">
      <FormMessage error>{organizationError(error)}</FormMessage>
      <button
        className="secondary-button"
        onClick={() => {
          void retry();
        }}
      >
        Try again
      </button>
    </div>
  );
}

/** Keep the same intention on manual retries; never retry a mutation automatically. */
export function useIdempotentCreate() {
  const { api } = useApplication();
  const intent = useRef<{ payload: string; key: string } | null>(null);
  return async <T,>(path: string, payload: unknown): Promise<T> => {
    const fingerprint = JSON.stringify([path, payload]);
    if (intent.current?.payload !== fingerprint)
      intent.current = { payload: fingerprint, key: crypto.randomUUID() };
    const key = intent.current.key;
    const result = await api.mutate<T>(path, 'POST', payload, { idempotencyKey: key });
    if (intent.current?.key === key) intent.current = null;
    return result;
  };
}

export function ConfirmAction({
  label,
  title,
  children,
  action,
  disabled = false,
  reload,
}: {
  label: string;
  title: string;
  children: ReactNode;
  action: () => Promise<unknown>;
  disabled?: boolean;
  reload?: () => unknown;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await action();
      setOpen(false);
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          setFailure(null);
          setOpen(value);
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button type="button" className="secondary-button danger-button" disabled={disabled}>
          {label}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{children}</Dialog.Description>
          {failure ? <MutationNotice error={failure} reload={reload} /> : null}
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button className="secondary-button" disabled={busy}>
                Cancel
              </button>
            </Dialog.Close>
            <button
              className="primary-button compact-button"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? 'Working…' : label}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
