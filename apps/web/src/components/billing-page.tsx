'use client';

import { useQuery } from '@tanstack/react-query';
import type { BillingState } from '../client/billing-types';
import { ApiError } from '../client/api';
import { useApplication } from './application-provider';
import {
  LoadingResource,
  ResourceError,
  useOrganization,
  useScopeKey,
} from './organization-common';
import { OrganizationNavigation, WorkspaceShell } from './workspace-navigation';
import { BillingManagement } from './billing-operations';

function dateLabel(value: string | null) {
  return value
    ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not synchronized yet';
}
export function BillingPage({ organizationId }: { organizationId: string }) {
  const { api } = useApplication();
  const organization = useOrganization(organizationId);
  const billing = useQuery({
    queryKey: useScopeKey(organizationId, 'billing'),
    queryFn: async ({ signal }) => {
      const state = await api.get<BillingState>(`/organizations/${organizationId}/billing`, signal);
      if (state.mode !== 'SIMULATION') throw new ApiError(502, 'UNSUPPORTED_BILLING_MODE');
      return state;
    },
    enabled: Boolean(organization.data),
    refetchInterval: (query) => (query.state.status === 'error' ? false : 2000),
  });
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORGANIZATION</p>
          <h1>Billing</h1>
          <p className="auth-description">Plan limits and subscription state for this workspace.</p>
        </div>
        <span className="billing-simulation-badge">SIMULATION · No payment</span>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="billing" />
      {organization.isPending || (organization.data && billing.isPending) ? (
        <LoadingResource label="billing" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : billing.isError ? (
        <ResourceError error={billing.error} retry={billing.refetch} />
      ) : billing.data ? (
        <>
          <p className="billing-simulation-notice">
            Local/CI simulation only. No real subscription, invoice or payment is created. Pro’s
            illustrative price is €29/month.
          </p>
          <div className="workspace-columns billing-columns">
            <section className="settings-card billing-plan" aria-labelledby="billing-plan-title">
              <p className="eyebrow">CONFIRMED PLAN</p>
              <h2 id="billing-plan-title">
                {billing.data.plan === 'PRO' ? 'Pro' : 'Free'} plan · simulated
              </h2>
              <p className="billing-status">
                Subscription status: <strong>{billing.data.status.replaceAll('_', ' ')}</strong>
              </p>
              {billing.data.cancelAtPeriodEnd ? (
                <p className="billing-grace" role="status">
                  Cancellation is scheduled for{' '}
                  {billing.data.periodEnd ? (
                    <time dateTime={billing.data.periodEnd}>
                      {dateLabel(billing.data.periodEnd)}
                    </time>
                  ) : (
                    'the end of the current simulated billing period'
                  )}
                  .{' '}
                  {billing.data.plan === 'PRO'
                    ? 'Your simulated Pro plan is still active.'
                    : 'Current access follows the confirmed plan above.'}
                </p>
              ) : null}
              {!billing.data.growthAllowed ? (
                <p className="readonly-notice" role="status">
                  New allocations are paused while billing is refreshed. Existing work is preserved.
                </p>
              ) : (
                <p className="field-help">You can allocate within the current plan limits.</p>
              )}
              <p className="field-help">
                A downgrade preserves existing work. New allocations must fit the current limits.
              </p>
              {billing.data.graceEndsAt ? (
                <p className="billing-grace" role="status">
                  Payment grace ends {dateLabel(billing.data.graceEndsAt)}. This simulation does not
                  charge a payment method.
                </p>
              ) : null}
              <dl className="billing-limits">
                {(['members', 'teams', 'projects'] as const).map((dimension) => (
                  <div key={dimension}>
                    <dt>
                      {dimension === 'members'
                        ? 'Members and pending invitations'
                        : dimension === 'teams'
                          ? 'Active teams'
                          : 'Active projects'}
                    </dt>
                    <dd>
                      {billing.data!.usage ? `${billing.data!.usage[dimension]} / ` : ''}
                      {billing.data!.limits[dimension]}
                      {billing.data!.usage ? ' used' : ' limit'}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="field-help">
                Last synchronized: {dateLabel(billing.data.lastSyncedAt)}
              </p>
              <button
                type="button"
                className="secondary-button"
                disabled={billing.isFetching}
                onClick={() => void billing.refetch()}
              >
                Refresh billing
              </button>
            </section>
            {organization.data?.role === 'OWNER' && billing.data.canManage ? (
              <BillingManagement
                organizationId={organizationId}
                billing={billing.data}
                refresh={billing.refetch}
              />
            ) : (
              <aside className="settings-card">
                <h2>Billing access</h2>
                <p>
                  The current organization owner manages simulated checkout and portal actions. Your
                  permitted work stays available.
                </p>
              </aside>
            )}
          </div>
        </>
      ) : null}
    </WorkspaceShell>
  );
}
