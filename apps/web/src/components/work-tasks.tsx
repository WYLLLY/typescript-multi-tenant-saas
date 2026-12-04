'use client';

import { useState, type ReactNode } from 'react';
import { FormMessage } from './auth-page';
import type { OrganizationRole, Team } from '../client/organization-types';
import type { WorkAssignee, WorkProject, WorkTask } from '../client/work-types';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import {
  LoadingResource,
  MutationNotice,
  ResourceError,
  organizationError,
  useOrganization,
} from './organization-common';
import { LocalLink, OrganizationNavigation, WorkspaceShell } from './workspace-navigation';
import {
  canWriteWork,
  statuses,
  statusLabels,
  useWorkPage,
  useWorkResource,
  WorkPagination,
  WorkStatusBadge,
} from './work-common';
import { TaskForm } from './work-forms';

function TaskStatusAction({ task, completed }: { task: WorkTask; completed: () => unknown }) {
  const { api } = useApplication();
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="work-status-action" role="group" aria-label={`Change status for ${task.title}`}>
      {statuses.map((status) => (
        <button
          key={status}
          className="secondary-button"
          aria-label={`Move ${task.title} to ${statusLabels[status]}`}
          disabled={busy || status === task.status}
          onClick={() => {
            setBusy(true);
            setFailure(null);
            void api
              .mutate(
                `/organizations/${task.organizationId}/tasks/${task.id}`,
                'PATCH',
                { status },
                { ifMatch: task.version },
              )
              .then(() => completed())
              .catch((error: unknown) => {
                if (!isCancelled(error)) setFailure(error);
              })
              .finally(() => setBusy(false));
          }}
        >
          {statusLabels[status]}
        </button>
      ))}
      {failure ? <MutationNotice error={failure} reload={completed} /> : null}
    </div>
  );
}

function TaskResults({
  organizationId,
  tasks,
  assignees,
  writable,
  reload,
}: {
  organizationId: string;
  tasks: WorkTask[];
  assignees: WorkAssignee[];
  writable: boolean;
  reload: () => unknown;
}) {
  const [view, setView] = useState<'table' | 'board'>('table');
  return (
    <>
      <div className="work-view-switch" role="group" aria-label="Task view">
        <button
          className="secondary-button"
          aria-pressed={view === 'table'}
          onClick={() => setView('table')}
        >
          Table view
        </button>
        <button
          className="secondary-button"
          aria-pressed={view === 'board'}
          onClick={() => setView('board')}
        >
          Kanban view
        </button>
      </div>
      {tasks.length === 0 ? (
        <div className="empty-card">
          <h3>No matching tasks.</h3>
          <p>Adjust your filters or add a task to get started.</p>
        </div>
      ) : view === 'table' ? (
        <div className="work-table-scroll" role="region" aria-label="Task results" tabIndex={0}>
          <table className="work-table">
            <caption className="visually-hidden">
              Tasks visible with your current permissions and filters
            </caption>
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Status</th>
                <th scope="col">Priority</th>
                <th scope="col">Assignee</th>
                <th scope="col">Due date</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id}>
                  <th scope="row">
                    <LocalLink href={`/organizations/${organizationId}/tasks/${task.id}`}>
                      <span className="work-number">#{task.number}</span> {task.title}
                    </LocalLink>
                  </th>
                  <td>
                    <WorkStatusBadge status={task.status} />
                  </td>
                  <td>{task.priority[0] + task.priority.slice(1).toLowerCase()}</td>
                  <td>
                    {assignees.find((person) => person.userId === task.assigneeUserId)
                      ?.displayName ?? (task.assigneeUserId ? 'Team member' : 'Unassigned')}
                  </td>
                  <td>
                    {task.dueDate ? (
                      <time dateTime={task.dueDate}>{task.dueDate}</time>
                    ) : (
                      'No due date'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="work-board">
          {statuses.map((status) => (
            <section
              key={status}
              aria-label={`${statusLabels[status]} tasks`}
              className="work-lane"
            >
              <h3>{statusLabels[status]}</h3>
              <ul>
                {tasks
                  .filter((task) => task.status === status)
                  .map((task) => (
                    <li key={task.id}>
                      <LocalLink
                        className="work-task-card-title"
                        href={`/organizations/${organizationId}/tasks/${task.id}`}
                      >
                        <span className="work-number">#{task.number}</span> {task.title}
                      </LocalLink>
                      <p className="field-help">{task.priority.toLowerCase()} priority</p>
                      {writable ? (
                        <TaskStatusAction key={task.version} task={task} completed={reload} />
                      ) : (
                        <WorkStatusBadge status={task.status} />
                      )}
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export function TaskFilters({
  apply,
  assignees,
  teams,
  global = false,
  projectId = '',
  projectFilter,
}: {
  apply: (values: Record<string, string>) => void;
  assignees: WorkAssignee[];
  teams?: Team[];
  global?: boolean;
  projectId?: string;
  projectFilter?: ReactNode;
}) {
  const [values, setValues] = useState({
    q: '',
    status: '',
    priority: '',
    assigneeUserId: '',
    dueFrom: '',
    dueTo: '',
    teamId: '',
    limit: '25',
  });
  const set = (name: keyof typeof values, value: string) => setValues({ ...values, [name]: value });
  const selectedAssignee =
    values.assigneeUserId === 'unassigned' ||
    assignees.some((person) => person.userId === values.assigneeUserId)
      ? values.assigneeUserId
      : '';
  return (
    <form
      className="work-filters work-task-filters"
      onSubmit={(event) => {
        event.preventDefault();
        const { teamId, ...filters } = values;
        const scopedFilters = { ...filters, assigneeUserId: selectedAssignee };
        apply(global ? { ...scopedFilters, teamId, projectId } : scopedFilters);
      }}
    >
      <div className="form-field">
        <label htmlFor="task-search">Search tasks</label>
        <input
          id="task-search"
          type="search"
          maxLength={200}
          value={values.q}
          onChange={(event) => set('q', event.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="task-status-filter">Filter by status</label>
        <select
          id="task-status-filter"
          value={values.status}
          onChange={(event) => set('status', event.target.value)}
        >
          <option value="">Any status</option>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="task-priority-filter">Filter by priority</label>
        <select
          id="task-priority-filter"
          value={values.priority}
          onChange={(event) => set('priority', event.target.value)}
        >
          <option value="">Any priority</option>
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="task-assignee-filter">Filter by assignee</label>
        <select
          id="task-assignee-filter"
          value={selectedAssignee}
          onChange={(event) => set('assigneeUserId', event.target.value)}
        >
          <option value="">Anyone</option>
          <option value="unassigned">Unassigned</option>
          {assignees.map((person) => (
            <option key={person.userId} value={person.userId}>
              {person.displayName}
            </option>
          ))}
        </select>
      </div>
      {global ? (
        <div className="form-field">
          <label htmlFor="task-team-filter">Filter task team</label>
          <select
            id="task-team-filter"
            value={values.teamId}
            onChange={(event) => set('teamId', event.target.value)}
          >
            <option value="">All permitted teams</option>
            {teams?.map((team) => (
              <option value={team.id} key={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {global ? projectFilter : null}
      <div className="form-field">
        <label htmlFor="task-due-from">Due on or after</label>
        <input
          id="task-due-from"
          type="date"
          value={values.dueFrom}
          onChange={(event) => set('dueFrom', event.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="task-due-to">Due on or before</label>
        <input
          id="task-due-to"
          type="date"
          value={values.dueTo}
          onChange={(event) => set('dueTo', event.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="task-page-size">Tasks per page</label>
        <select
          id="task-page-size"
          value={values.limit}
          onChange={(event) => set('limit', event.target.value)}
        >
          <option value="5">5</option>
          <option value="25">25</option>
          <option value="100">100</option>
        </select>
      </div>
      <button className="secondary-button">Apply task filters</button>
    </form>
  );
}

export function ProjectTasks({
  organizationId,
  project,
  role,
}: {
  organizationId: string;
  project: WorkProject;
  role: OrganizationRole;
}) {
  const tasks = useWorkPage<WorkTask>(
    organizationId,
    'project-tasks',
    `/organizations/${organizationId}/projects/${project.id}/tasks`,
  );
  const assignees = useWorkResource<{ items: WorkAssignee[] }>(
    organizationId,
    'assignees',
    `/organizations/${organizationId}/projects/${project.id}/assignees`,
  );
  const writable = canWriteWork(role) && !project.archivedAt;
  return (
    <section className="work-project-tasks" aria-labelledby="project-tasks-title">
      <div className="section-heading">
        <h2 id="project-tasks-title">Tasks</h2>
        <p className="field-help">Only permitted work appears in these results.</p>
      </div>
      <TaskFilters apply={tasks.apply} assignees={assignees.data?.items ?? []} />
      {tasks.isPending ? (
        <LoadingResource label="tasks" />
      ) : tasks.isError ? (
        <ResourceError error={tasks.error} retry={tasks.refetch} />
      ) : (
        <TaskResults
          organizationId={organizationId}
          tasks={tasks.data.items}
          assignees={assignees.data?.items ?? []}
          writable={writable}
          reload={tasks.refetch}
        />
      )}
      <WorkPagination page={tasks.page} previous={tasks.previous} next={tasks.next} />
      {writable ? (
        <section
          className="settings-card organization-settings work-task-create"
          aria-labelledby="create-task-title"
        >
          <h2 id="create-task-title">Create a task</h2>
          {assignees.isPending ? (
            <LoadingResource label="assignees" />
          ) : assignees.isError ? (
            <ResourceError error={assignees.error} retry={assignees.refetch} />
          ) : (
            <TaskForm
              organizationId={organizationId}
              projectId={project.id}
              assignees={assignees.data.items}
            />
          )}
        </section>
      ) : null}
    </section>
  );
}

function OrganizationTaskFilters({
  organizationId,
  teams,
  apply,
}: {
  organizationId: string;
  teams?: Team[];
  apply: (values: Record<string, string>) => void;
}) {
  const projects = useWorkPage<WorkProject>(
    organizationId,
    'task-filter-projects',
    `/organizations/${organizationId}/projects`,
    'archived=all&limit=25',
  );
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<WorkProject | null>(null);
  const assignees = useWorkResource<{ items: WorkAssignee[] }>(
    organizationId,
    'assignees',
    `/organizations/${organizationId}/projects/${selected?.id ?? 'pending'}/assignees`,
    Boolean(selected),
  );
  const projectFilter = (
    <fieldset className="work-project-picker">
      <legend>Project filter</legend>
      <div className="form-field">
        <label htmlFor="task-project-search">Find project by title</label>
        <input
          id="task-project-search"
          type="search"
          maxLength={200}
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </div>
      <button
        type="button"
        className="secondary-button"
        onClick={() => projects.apply({ q: q.trim(), archived: 'all' })}
      >
        Find projects
      </button>
      {projects.isPending ? (
        <LoadingResource label="project choices" />
      ) : projects.isError ? (
        <div className="resource-error">
          <FormMessage error>{organizationError(projects.error)}</FormMessage>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void projects.refetch()}
          >
            Retry project choices
          </button>
        </div>
      ) : (
        <div className="form-field">
          <label htmlFor="task-project-filter">Filter task project</label>
          <select
            id="task-project-filter"
            value={selected?.id ?? ''}
            onChange={(event) =>
              setSelected(
                projects.data.items.find((project) => project.id === event.target.value) ?? null,
              )
            }
          >
            <option value="">All permitted projects</option>
            {selected && !projects.data.items.some((project) => project.id === selected.id) ? (
              <option value={selected.id}>{selected.title}</option>
            ) : null}
            {projects.data.items.map((project) => (
              <option value={project.id} key={project.id}>
                {project.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <WorkPagination
        page={projects.page}
        previous={projects.previous}
        next={projects.next}
        label="Project filter pages"
        previousLabel="Previous project choices"
        nextLabel="More project choices"
      />
    </fieldset>
  );
  return (
    <TaskFilters
      apply={apply}
      assignees={assignees.data?.items ?? []}
      teams={teams}
      global
      projectId={selected?.id ?? ''}
      projectFilter={projectFilter}
    />
  );
}

export function WorkTasksPage({ organizationId }: { organizationId: string }) {
  const organization = useOrganization(organizationId);
  const tasks = useWorkPage<WorkTask>(
    organizationId,
    'organization-tasks',
    `/organizations/${organizationId}/tasks`,
  );
  const teams = useWorkResource<{ items: Team[] }>(
    organizationId,
    'work-teams',
    `/organizations/${organizationId}/teams`,
  );
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORGANIZATION WORK</p>
          <h1>Tasks</h1>
          <p className="auth-description">Find work across the projects you can access.</p>
        </div>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="tasks" />
      {organization.isPending ? (
        <LoadingResource label="organization" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : (
        <>
          <OrganizationTaskFilters
            organizationId={organizationId}
            apply={tasks.apply}
            teams={teams.data?.items}
          />
          {tasks.isPending ? (
            <LoadingResource label="tasks" />
          ) : tasks.isError ? (
            <ResourceError error={tasks.error} retry={tasks.refetch} />
          ) : (
            <TaskResults
              organizationId={organizationId}
              tasks={tasks.data.items}
              assignees={[]}
              writable={false}
              reload={tasks.refetch}
            />
          )}
          <WorkPagination page={tasks.page} previous={tasks.previous} next={tasks.next} />
        </>
      )}
    </WorkspaceShell>
  );
}
