'use client';

import type { AdminDashboard, Dashboard } from '../client/insights-types';
import {
  BillingSummary,
  InsightError,
  SnapshotNote,
  Statistics,
  StatusBreakdown,
  useInsight,
} from './insights-common';
import { LoadingResource } from './organization-common';
import { LocalLink, OrganizationNavigation, WorkspaceShell } from './workspace-navigation';

export function DashboardPage({ organizationId }: { organizationId: string }) {
  const result = useInsight<Dashboard>(organizationId, 'dashboard');
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR VISIBLE WORK</p>
          <h1>My dashboard</h1>
          <p className="auth-description">A snapshot of the active work you can access.</p>
        </div>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="dashboard" />
      {result.isPending ? (
        <LoadingResource label="dashboard" />
      ) : result.isError ? (
        <InsightError error={result.error} retry={result.refetch} />
      ) : (
        <>
          <Statistics
            items={[
              ['Visible projects', result.data.totals.projects],
              ['Visible tasks', result.data.totals.tasks],
              ['Overdue tasks', result.data.totals.overdueTasks],
              ['Assigned to me', result.data.totals.assignedToMe],
            ]}
          />
          <SnapshotNote asOf={result.data.asOf} />
          <StatusBreakdown statuses={result.data.taskStatuses} />
          <section className="insight-panel" aria-labelledby="my-tasks-title">
            <h2 id="my-tasks-title">My open tasks</h2>
            <p>Up to five open assignments, with the earliest due dates first.</p>
            {result.data.myTasks.length ? (
              <ul className="insight-task-list">
                {result.data.myTasks.map((task) => (
                  <li key={task.id}>
                    <LocalLink href={`/organizations/${organizationId}/tasks/${task.id}`}>
                      {task.title}
                    </LocalLink>
                    <span>
                      {task.status === 'IN_PROGRESS' ? 'In progress' : 'To do'} ·{' '}
                      {task.priority.toLowerCase()} priority ·{' '}
                      {task.dueDate ? (
                        <time dateTime={task.dueDate}>{task.dueDate}</time>
                      ) : (
                        'No due date'
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No open tasks are assigned to you.</p>
            )}
          </section>
          <BillingSummary billing={result.data.billing} organizationId={organizationId} />
        </>
      )}
    </WorkspaceShell>
  );
}

export function AdminDashboardPage({ organizationId }: { organizationId: string }) {
  const result = useInsight<AdminDashboard>(organizationId, 'admin-dashboard');
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORGANIZATION OVERVIEW</p>
          <h1>Organization dashboard</h1>
          <p className="auth-description">
            Current membership and active work across this organization.
          </p>
        </div>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="admin" />
      {result.isPending ? (
        <LoadingResource label="organization dashboard" />
      ) : result.isError ? (
        <InsightError error={result.error} retry={result.refetch} />
      ) : (
        <>
          <Statistics
            items={[
              ['Members', result.data.totals.members],
              ['Pending invitations', result.data.totals.pendingInvitations],
              ['Active teams', result.data.totals.activeTeams],
              ['Active projects', result.data.totals.activeProjects],
              ['Active tasks', result.data.totals.activeTasks],
              ['Overdue tasks', result.data.totals.overdueTasks],
            ]}
          />
          <SnapshotNote asOf={result.data.asOf} />
          <StatusBreakdown statuses={result.data.taskStatuses} />
          <BillingSummary billing={result.data.billing} organizationId={organizationId} />
        </>
      )}
    </WorkspaceShell>
  );
}
