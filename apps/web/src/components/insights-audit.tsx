'use client';

import { useState } from 'react';
import type { AuditPage } from '../client/insights-types';
import { InsightError, useInsight } from './insights-common';
import { LoadingResource } from './organization-common';
import { OrganizationNavigation, WorkspaceShell } from './workspace-navigation';

const defaults = {
  action: '',
  resourceType: '',
  actorType: '',
  fromDate: '',
  toDate: '',
  limit: '25',
};
const actionLabels = new Map([
  ['task.created', 'Task created'],
  ['task.updated', 'Task updated'],
  ['project.created', 'Project created'],
  ['organization.created', 'Organization created'],
]);

export function AuditLogPage({ organizationId }: { organizationId: string }) {
  const [draft, setDraft] = useState(defaults);
  const [filters, setFilters] = useState(defaults);
  const [cursor, setCursor] = useState<string | null>(null);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (cursor) params.set('cursor', cursor);
  const result = useInsight<AuditPage>(organizationId, 'audit-events', params.toString());
  const update = (key: keyof typeof defaults, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORGANIZATION ACTIVITY</p>
          <h1>Audit log</h1>
          <p className="auth-description">Recorded actions with UTC dates and exact filters.</p>
        </div>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="audit" />
      <form
        className="insight-audit-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const nextFilters = {
            ...draft,
            action: draft.action.trim(),
            resourceType: draft.resourceType.trim(),
          };
          if (!cursor && JSON.stringify(nextFilters) === JSON.stringify(filters))
            void result.refetch();
          setCursor(null);
          setFilters(nextFilters);
        }}
      >
        <div className="form-field">
          <label htmlFor="audit-action">Exact action</label>
          <input
            id="audit-action"
            maxLength={80}
            value={draft.action}
            onChange={(event) => update('action', event.target.value)}
            placeholder="task.created"
          />
        </div>
        <div className="form-field">
          <label htmlFor="audit-resource">Resource type</label>
          <input
            id="audit-resource"
            maxLength={40}
            value={draft.resourceType}
            onChange={(event) => update('resourceType', event.target.value)}
            placeholder="task"
          />
        </div>
        <div className="form-field">
          <label htmlFor="audit-actor">Actor type</label>
          <select
            id="audit-actor"
            value={draft.actorType}
            onChange={(event) => update('actorType', event.target.value)}
          >
            <option value="">All actors</option>
            <option value="USER">User</option>
            <option value="SYSTEM">System</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="audit-from">From date (UTC)</label>
          <input
            id="audit-from"
            type="date"
            value={draft.fromDate}
            onChange={(event) => update('fromDate', event.target.value)}
          />
        </div>
        <div className="form-field">
          <label htmlFor="audit-to">To date (UTC)</label>
          <input
            id="audit-to"
            type="date"
            value={draft.toDate}
            onChange={(event) => update('toDate', event.target.value)}
          />
        </div>
        <div className="form-field">
          <label htmlFor="audit-limit">Events per page</label>
          <select
            id="audit-limit"
            value={draft.limit}
            onChange={(event) => update('limit', event.target.value)}
          >
            {[5, 10, 25, 50, 100].map((limit) => (
              <option key={limit} value={limit}>
                {limit}
              </option>
            ))}
          </select>
        </div>
        <button className="secondary-button" type="submit">
          Apply audit filters
        </button>
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            setDraft(defaults);
            setFilters(defaults);
            setCursor(null);
          }}
        >
          Reset filters
        </button>
      </form>
      {result.isFetching ? <LoadingResource label="audit events" /> : null}
      {result.isError ? (
        <InsightError error={result.error} retry={result.refetch} />
      ) : result.data ? (
        <>
          {result.data.items.length ? (
            <div
              className="insight-audit-scroll"
              role="region"
              aria-label="Audit events"
              tabIndex={0}
            >
              <table className="insight-audit-table" aria-label="Audit events">
                <caption>
                  Immutable activity, newest first. Actor names and private resource contents are
                  not included.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Time (UTC)</th>
                    <th scope="col">Action</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Resource</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.items.map((event) => (
                    <tr key={event.id} data-event-id={event.id}>
                      <td>
                        <time dateTime={event.createdAt}>
                          {event.createdAt.replace('T', ' ').replace('Z', ' UTC')}
                        </time>
                      </td>
                      <td>
                        <span>{actionLabels.get(event.action) ?? event.action}</span>
                        <code>{event.action}</code>
                      </td>
                      <td>
                        {event.actorType === 'SYSTEM' ? 'System' : 'User'}
                        {event.actorId ? <code>{event.actorId}</code> : null}
                      </td>
                      <td>
                        {event.resourceType}
                        {event.resourceId ? <code>{event.resourceId}</code> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p role="status">No audit events match these filters.</p>
          )}
          <div className="insight-pagination" aria-label="Audit pagination">
            <button
              type="button"
              className="secondary-button"
              disabled={result.isFetching}
              onClick={() => {
                if (cursor) setCursor(null);
                else void result.refetch();
              }}
            >
              First page
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={!result.data.nextCursor || result.isFetching}
              onClick={() => setCursor(result.data.nextCursor)}
            >
              Next page
            </button>
            <span aria-live="polite">
              {cursor ? 'Following page' : 'First page'} · {result.data.items.length} events
            </span>
          </div>
          <p className="insight-note">
            New activity appears when you refresh the first page. Following pages continue the
            current activity stream.
          </p>
        </>
      ) : null}
    </WorkspaceShell>
  );
}
