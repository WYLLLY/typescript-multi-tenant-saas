'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApplication } from './application-provider';
import { useScopeKey } from './organization-common';
import type { OrganizationRole } from '../client/organization-types';
import type { WorkPage, WorkStatus } from '../client/work-types';

export const statusLabels: Record<WorkStatus, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
};
export const statuses: WorkStatus[] = ['TODO', 'IN_PROGRESS', 'DONE'];
export const canWriteWork = (role: OrganizationRole) => role !== 'VIEWER';

export function useWorkResource<T>(
  organizationId: string,
  resource: string,
  path: string,
  enabled = true,
) {
  const { api } = useApplication();
  const key = useScopeKey(organizationId, resource, path);
  return useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<T>(path, signal), enabled });
}

/** Per-document, principal-scoped pages. Filter changes discard prior cursors. */
export function useWorkPage<T>(
  organizationId: string,
  resource: string,
  path: string,
  initialQuery = 'limit=25',
) {
  const { api } = useApplication();
  const [query, setQuery] = useState(initialQuery);
  const [history, setHistory] = useState<(string | null)[]>([null]);
  const [index, setIndex] = useState(0);
  const cursor = history[index] ?? null;
  const params = new URLSearchParams(query);
  if (cursor) params.set('cursor', cursor);
  const suffix = params.toString();
  const key = [...useScopeKey(organizationId, resource, path), suffix];
  const result = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<WorkPage<T>>(`${path}?${suffix}`, signal),
  });
  return {
    ...result,
    apply(filters: Record<string, string>) {
      const next = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) if (value) next.set(name, value);
      if (!next.has('limit')) next.set('limit', '25');
      setHistory([null]);
      setIndex(0);
      setQuery(next.toString());
    },
    previous: index > 0 ? () => setIndex(index - 1) : undefined,
    next: result.data?.nextCursor
      ? () => {
          setHistory([...history.slice(0, index + 1), result.data!.nextCursor]);
          setIndex(index + 1);
        }
      : undefined,
    page: index + 1,
  };
}

export function WorkPagination({
  page,
  previous,
  next,
  label = 'Results pagination',
  previousLabel = 'Previous page',
  nextLabel = 'Next page',
}: {
  page: number;
  previous?: () => void;
  next?: () => void;
  label?: string;
  previousLabel?: string;
  nextLabel?: string;
}) {
  return (
    <nav className="work-pagination" aria-label={label}>
      <button type="button" className="secondary-button" disabled={!previous} onClick={previous}>
        {previousLabel}
      </button>
      <span aria-live="polite">Page {page}</span>
      <button type="button" className="secondary-button" disabled={!next} onClick={next}>
        {nextLabel}
      </button>
    </nav>
  );
}

export function WorkStatusBadge({ status }: { status: WorkStatus }) {
  return (
    <span className={`work-status work-status-${status.toLowerCase()}`}>
      {statusLabels[status]}
    </span>
  );
}
