'use client';

import type { WorkAssignee, WorkProject, WorkTask } from '../client/work-types';
import { useApplication } from './application-provider';
import {
  ConfirmAction,
  LoadingResource,
  ResourceError,
  useOrganization,
} from './organization-common';
import { LocalLink, OrganizationNavigation, WorkspaceShell } from './workspace-navigation';
import { canWriteWork, useWorkResource, WorkStatusBadge } from './work-common';
import { TaskForm } from './work-forms';
import { WorkComments } from './work-comments';

export function WorkTaskPage({
  organizationId,
  taskId,
}: {
  organizationId: string;
  taskId: string;
}) {
  const { api, navigate } = useApplication();
  const organization = useOrganization(organizationId);
  const task = useWorkResource<WorkTask>(
    organizationId,
    'task',
    `/organizations/${organizationId}/tasks/${taskId}`,
  );
  const project = useWorkResource<WorkProject>(
    organizationId,
    'project',
    `/organizations/${organizationId}/projects/${task.data?.projectId ?? 'pending'}`,
    Boolean(task.data),
  );
  const assignees = useWorkResource<{ items: WorkAssignee[] }>(
    organizationId,
    'assignees',
    `/organizations/${organizationId}/projects/${task.data?.projectId ?? 'pending'}/assignees`,
    Boolean(task.data),
  );
  const pending =
    organization.isPending || task.isPending || Boolean(task.data && project.isPending);
  const writable = Boolean(
    organization.data &&
    canWriteWork(organization.data.role) &&
    project.data &&
    !project.data.archivedAt,
  );
  return (
    <WorkspaceShell organizationId={organizationId}>
      {pending ? (
        <LoadingResource label="task" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : task.isError ? (
        <ResourceError error={task.error} retry={task.refetch} />
      ) : project.isError ? (
        <ResourceError error={project.error} retry={project.refetch} />
      ) : task.data && project.data && organization.data ? (
        <>
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                {project.data.title} / TASK #{task.data.number}
              </p>
              <h1>{task.data.title}</h1>
            </div>
            <WorkStatusBadge status={task.data.status} />
          </div>
          <OrganizationNavigation organizationId={organizationId} current="tasks" />
          <LocalLink
            className="work-back-link"
            href={`/organizations/${organizationId}/projects/${project.data.id}`}
          >
            ← {project.data.title}
          </LocalLink>
          {project.data.archivedAt ? (
            <p className="readonly-notice">
              This project is archived. Its tasks and comments are read-only.
            </p>
          ) : null}
          <div className="workspace-columns work-task-detail">
            <section className="settings-card" aria-labelledby="task-details-title">
              <h2 id="task-details-title">Task details</h2>
              <p className="work-plain-text">{task.data.description || 'No description yet.'}</p>
              <dl className="work-task-metadata">
                <div>
                  <dt>Priority</dt>
                  <dd>{task.data.priority[0] + task.data.priority.slice(1).toLowerCase()}</dd>
                </div>
                <div>
                  <dt>Assignee</dt>
                  <dd>
                    {assignees.data?.items.find(
                      (person) => person.userId === task.data.assigneeUserId,
                    )?.displayName ?? (task.data.assigneeUserId ? 'Team member' : 'Unassigned')}
                  </dd>
                </div>
                <div>
                  <dt>Due date</dt>
                  <dd>
                    {task.data.dueDate ? (
                      <time dateTime={task.data.dueDate}>{task.data.dueDate}</time>
                    ) : (
                      'No due date'
                    )}
                  </dd>
                </div>
              </dl>
              {writable ? (
                <>
                  <h3>Edit task</h3>
                  {assignees.isPending ? (
                    <LoadingResource label="assignees" />
                  ) : assignees.isError ? (
                    <ResourceError error={assignees.error} retry={assignees.refetch} />
                  ) : (
                    <TaskForm
                      key={task.data.version}
                      organizationId={organizationId}
                      projectId={project.data.id}
                      assignees={assignees.data.items}
                      task={task.data}
                      completed={task.refetch}
                    />
                  )}
                  <div className="lifecycle-action">
                    <ConfirmAction
                      label="Delete task"
                      title="Delete this task?"
                      reload={task.refetch}
                      action={async () => {
                        await api.mutate(
                          `/organizations/${organizationId}/tasks/${taskId}`,
                          'DELETE',
                          {},
                          { ifMatch: task.data.version },
                        );
                        navigate(
                          `/organizations/${organizationId}/projects/${project.data.id}`,
                          false,
                        );
                      }}
                    >
                      <span>
                        The task and its comments will no longer appear in work results. This action
                        cannot be undone here.
                      </span>
                    </ConfirmAction>
                  </div>
                </>
              ) : null}
            </section>
            <WorkComments
              organizationId={organizationId}
              taskId={taskId}
              role={organization.data.role}
              writable={writable}
            />
          </div>
        </>
      ) : null}
    </WorkspaceShell>
  );
}
