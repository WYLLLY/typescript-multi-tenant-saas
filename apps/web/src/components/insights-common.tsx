'use client';

import { useQuery } from '@tanstack/react-query';
import type { InsightBilling, Dashboard } from '../client/insights-types';
import { ApiError } from '../client/api';
import { useApplication } from './application-provider';
import { FormMessage } from './auth-page';
import { organizationError, useScopeKey } from './organization-common';
import { LocalLink } from './workspace-navigation';

export function useInsight<T>(organizationId: string, route: string, query = '') {
  const { api } = useApplication();
  const key = useScopeKey(organizationId, route);
  return useQuery({
    queryKey: [...key, query],
    queryFn: ({ signal }) =>
      api.get<T>(`/organizations/${organizationId}/${route}${query ? `?${query}` : ''}`, signal),
  });
}

export function InsightError({ error, retry }: { error: unknown; retry: () => unknown }) {
  const message =
    error instanceof ApiError && error.status === 403
      ? 'Only organization owners and administrators can view this page.'
      : error instanceof ApiError && error.status === 422
        ? 'These audit filters or this page cursor are invalid or expired. Apply valid filters to start again.'
        : error instanceof ApiError && error.status === 503
          ? 'This information is temporarily unavailable. Try again.'
          : organizationError(error);
  return (
    <div className="resource-error">
      <FormMessage error>{message}</FormMessage>
      <button type="button" className="secondary-button" onClick={() => void retry()}>
        Try again
      </button>
    </div>
  );
}

export function Statistics({ items }: { items: [string, number][] }) {
  return (
    <dl className="insight-statistics">
      {items.map(([label, count]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StatusBreakdown({ statuses }: { statuses: Dashboard['taskStatuses'] }) {
  return (
    <section className="insight-panel" aria-labelledby="task-status-title">
      <h2 id="task-status-title">Task status</h2>
      <Statistics
        items={[
          ['To do', statuses.TODO],
          ['In progress', statuses.IN_PROGRESS],
          ['Done', statuses.DONE],
        ]}
      />
    </section>
  );
}

export function SnapshotNote({ asOf }: { asOf: string }) {
  return (
    <p className="insight-note">
      Snapshot: <time dateTime={asOf}>{asOf.replace('T', ' ').replace('Z', ' UTC')}</time>. Overdue
      means a due date before {asOf.slice(0, 10)} in UTC; completed tasks are excluded.
    </p>
  );
}

export function BillingSummary({
  billing,
  organizationId,
}: {
  billing: InsightBilling;
  organizationId: string;
}) {
  return (
    <section className="insight-panel" aria-labelledby="insight-billing-title">
      <h2 id="insight-billing-title">Current plan: {billing.plan === 'PRO' ? 'Pro' : 'Free'}</h2>
      <span className="plan-badge">SIMULATION · No payment</span>
      <p>
        Plan limits: {billing.limits.members} members, {billing.limits.teams} teams,{' '}
        {billing.limits.projects} active projects.
      </p>
      {!billing.growthAllowed ? (
        <p role="status">
          Growth is paused. Existing work is preserved.{' '}
          {billing.reason === 'BILLING_STALE'
            ? 'Billing status needs to be refreshed before adding or restoring resources.'
            : 'Review your current plan and allocations before adding resources.'}
        </p>
      ) : (
        <p>Growth is available within the current plan limits.</p>
      )}
      {billing.graceEndsAt ? (
        <p>
          Grace period ends <time dateTime={billing.graceEndsAt}>{billing.graceEndsAt}</time>.
        </p>
      ) : null}
      {billing.staleAt ? (
        <p>
          Billing refresh deadline: <time dateTime={billing.staleAt}>{billing.staleAt}</time>.
        </p>
      ) : null}
      <LocalLink href={`/organizations/${organizationId}/billing`}>View billing</LocalLink>
    </section>
  );
}
