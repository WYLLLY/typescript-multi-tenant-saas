'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Team } from '../client/organization-types';
import type { WorkAssignee, WorkProject, WorkTask } from '../client/work-types';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { FormField, FormMessage } from './auth-page';
import { MutationNotice, useIdempotentCreate } from './organization-common';

const title = z.string().trim().min(1, 'Enter a title.').max(160, 'Use 160 characters or fewer.');
const projectSchema = z.object({
  title,
  description: z.string().max(10000),
  teamId: z.string().uuid('Choose a team.'),
});
const taskSchema = z.object({
  title,
  description: z.string().max(10000),
  status: z.enum(['TODO', 'IN_PROGRESS', 'DONE']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  dueDate: z.string(),
  assigneeUserId: z.string(),
});

function LongField({
  id,
  label,
  error,
  ...rest
}: React.ComponentPropsWithRef<'textarea'> & { id: string; label: string; error?: string }) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        {...rest}
        id={id}
        rows={4}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ProjectForm({
  organizationId,
  teams,
  project,
  completed,
}: {
  organizationId: string;
  teams: Team[];
  project?: WorkProject;
  completed?: () => unknown;
}) {
  const { api, navigate } = useApplication();
  const create = useIdempotentCreate();
  const [failure, setFailure] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      title: project?.title ?? '',
      description: project?.description ?? '',
      teamId: project?.teamId ?? '',
    },
  });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    setSaved(false);
    try {
      if (project) {
        await api.mutate(
          `/organizations/${organizationId}/projects/${project.id}`,
          'PATCH',
          { title: body.title, description: body.description },
          { ifMatch: project.version },
        );
        await completed?.();
        setSaved(true);
      } else {
        const result = await create<WorkProject>(`/organizations/${organizationId}/projects`, body);
        navigate(`/organizations/${organizationId}/projects/${result.id}`, false);
      }
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="work-project-title"
        label="Project title"
        required
        maxLength={320}
        {...register('title')}
        error={errors.title?.message}
      />
      <LongField
        id="work-project-description"
        label="Project description"
        maxLength={20000}
        {...register('description')}
        error={errors.description?.message}
      />
      {project ? (
        <input type="hidden" {...register('teamId')} />
      ) : (
        <div className="form-field">
          <label htmlFor="work-project-team">Project team</label>
          <select
            id="work-project-team"
            {...register('teamId')}
            aria-invalid={Boolean(errors.teamId)}
            aria-describedby={errors.teamId ? 'project-team-error' : undefined}
          >
            <option value="">Choose a team</option>
            {teams
              .filter((team) => !team.archivedAt)
              .map((team) => (
                <option value={team.id} key={team.id}>
                  {team.name}
                </option>
              ))}
          </select>
          {errors.teamId ? (
            <p id="project-team-error" className="field-error" role="alert">
              {errors.teamId.message}
            </p>
          ) : null}
        </div>
      )}
      {failure ? <MutationNotice error={failure} reload={completed} /> : null}
      {saved ? <FormMessage>Project updated.</FormMessage> : null}
      <button className="primary-button compact-button" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : project ? 'Save project' : 'Create project'}
      </button>
    </form>
  );
}

export function TaskForm({
  organizationId,
  projectId,
  assignees,
  task,
  completed,
}: {
  organizationId: string;
  projectId: string;
  assignees: WorkAssignee[];
  task?: WorkTask;
  completed?: () => unknown;
}) {
  const { api, navigate } = useApplication();
  const create = useIdempotentCreate();
  const [failure, setFailure] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: task?.title ?? '',
      description: task?.description ?? '',
      status: task?.status ?? ('TODO' as const),
      priority: task?.priority ?? ('MEDIUM' as const),
      dueDate: task?.dueDate ?? '',
      assigneeUserId: task?.assigneeUserId ?? '',
    },
  });
  const submit = handleSubmit(async (body) => {
    setFailure(null);
    setSaved(false);
    try {
      const input = {
        ...body,
        dueDate: body.dueDate || null,
        assigneeUserId: body.assigneeUserId || null,
      };
      if (task) {
        await api.mutate(`/organizations/${organizationId}/tasks/${task.id}`, 'PATCH', input, {
          ifMatch: task.version,
        });
        await completed?.();
        setSaved(true);
      } else {
        const result = await create<WorkTask>(
          `/organizations/${organizationId}/projects/${projectId}/tasks`,
          input,
        );
        navigate(`/organizations/${organizationId}/tasks/${result.id}`, false);
      }
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    }
  });
  return (
    <form className="compact-form" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField
        id="work-task-title"
        label="Task title"
        required
        maxLength={320}
        {...register('title')}
        error={errors.title?.message}
      />
      <LongField
        id="work-task-description"
        label="Task description"
        maxLength={20000}
        {...register('description')}
        error={errors.description?.message}
      />
      <div className="work-form-grid">
        <div className="form-field">
          <label htmlFor="work-task-status">Task status</label>
          <select id="work-task-status" {...register('status')}>
            <option value="TODO">To do</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="DONE">Done</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="work-task-priority">Task priority</label>
          <select id="work-task-priority" {...register('priority')}>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
          </select>
        </div>
      </div>
      <FormField id="work-task-due-date" label="Due date" type="date" {...register('dueDate')} />
      <div className="form-field">
        <label htmlFor="work-task-assignee">Task assignee</label>
        <select id="work-task-assignee" {...register('assigneeUserId')}>
          <option value="">Unassigned</option>
          {assignees.map((person) => (
            <option key={person.userId} value={person.userId}>
              {person.displayName}
            </option>
          ))}
        </select>
      </div>
      {failure ? <MutationNotice error={failure} reload={completed} /> : null}
      {saved ? <FormMessage>Task updated.</FormMessage> : null}
      <button className="primary-button compact-button" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : task ? 'Save task' : 'Create task'}
      </button>
    </form>
  );
}

export function CommentForm({
  organizationId,
  taskId,
  completed,
}: {
  organizationId: string;
  taskId: string;
  completed: () => unknown;
}) {
  const create = useIdempotentCreate();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [invalid, setInvalid] = useState(false);
  return (
    <form
      className="compact-form"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (!body.trim() || Array.from(body).length > 10000) {
          setInvalid(true);
          return;
        }
        setBusy(true);
        setInvalid(false);
        setFailure(null);
        void create(`/organizations/${organizationId}/tasks/${taskId}/comments`, { body })
          .then(async () => {
            setBody('');
            await completed();
          })
          .catch((error: unknown) => {
            if (!isCancelled(error)) setFailure(error);
          })
          .finally(() => setBusy(false));
      }}
    >
      <LongField
        id="work-comment-body"
        label="Comment"
        maxLength={20000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        error={invalid ? 'Enter a comment of 1–10000 characters.' : undefined}
        required
      />
      {failure ? <MutationNotice error={failure} /> : null}
      <button className="primary-button compact-button" disabled={busy}>
        {busy ? 'Posting…' : 'Post comment'}
      </button>
    </form>
  );
}
