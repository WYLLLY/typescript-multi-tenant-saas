'use client';

import { useState } from 'react';
import type { Team } from '../client/organization-types';
import type { WorkProject } from '../client/work-types';
import { useApplication } from './application-provider';
import {
  ConfirmAction,
  LoadingResource,
  ResourceError,
  useOrganization,
} from './organization-common';
import { LocalLink, OrganizationNavigation, WorkspaceShell } from './workspace-navigation';
import { canWriteWork, useWorkPage, useWorkResource, WorkPagination } from './work-common';
import { ProjectForm } from './work-forms';
import { ProjectTasks } from './work-tasks';

export function WorkProjectsPage({ organizationId }: { organizationId: string }) {
  const organization = useOrganization(organizationId);
  const teams = useWorkResource<{ items: Team[] }>(
    organizationId,
    'work-teams',
    `/organizations/${organizationId}/teams`,
  );
  const projects = useWorkPage<WorkProject>(
    organizationId,
    'projects',
    `/organizations/${organizationId}/projects`,
  );
  const [q, setQ] = useState('');
  const [teamId, setTeamId] = useState('');
  const [archived, setArchived] = useState('active');
  return (
    <WorkspaceShell organizationId={organizationId}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORGANIZATION WORK</p>
          <h1>Projects</h1>
          <p className="auth-description">A clear place for the work your team shares.</p>
        </div>
        <LocalLink className="plan-badge" href={`/organizations/${organizationId}/billing`}>
          View plan limits
        </LocalLink>
      </div>
      <OrganizationNavigation organizationId={organizationId} current="projects" />
      {organization.isPending ? (
        <LoadingResource label="organization" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : (
        <>
          <form
            className="work-filters"
            onSubmit={(event) => {
              event.preventDefault();
              projects.apply({ q: q.trim(), teamId, archived });
            }}
          >
            <div className="form-field">
              <label htmlFor="project-search">Search projects</label>
              <input
                id="project-search"
                maxLength={200}
                type="search"
                value={q}
                onChange={(event) => setQ(event.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="project-team-filter">Filter by team</label>
              <select
                id="project-team-filter"
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
              >
                <option value="">All permitted teams</option>
                {teams.data?.items.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="project-archive-filter">Project archive state</label>
              <select
                id="project-archive-filter"
                value={archived}
                onChange={(event) => setArchived(event.target.value)}
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
                <option value="all">All</option>
              </select>
            </div>
            <button className="secondary-button">Apply project filters</button>
          </form>
          <div className="workspace-columns work-columns">
            <section aria-labelledby="project-results-title">
              <h2 id="project-results-title">Your permitted projects</h2>
              {projects.isPending ? (
                <LoadingResource label="projects" />
              ) : projects.isError ? (
                <ResourceError error={projects.error} retry={projects.refetch} />
              ) : projects.data.items.length ? (
                <ul className="work-project-list">
                  {projects.data.items.map((project) => (
                    <li key={project.id}>
                      <LocalLink
                        className="work-project-card"
                        href={`/organizations/${organizationId}/projects/${project.id}`}
                      >
                        <div className="work-card-top">
                          <strong>{project.title}</strong>
                          <span className={project.archivedAt ? 'archived-badge' : 'active-badge'}>
                            {project.archivedAt ? 'Archived' : 'Active'}
                          </span>
                        </div>
                        <p>{project.description || 'No description yet.'}</p>
                        <span className="work-card-footer">
                          {teams.data?.items.find((team) => team.id === project.teamId)?.name ??
                            'Team project'}{' '}
                          <span aria-hidden="true">↗</span>
                        </span>
                      </LocalLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty-card">
                  <h3>No matching projects.</h3>
                  <p>Change your filters, or create a project for your team.</p>
                </div>
              )}
              <WorkPagination
                page={projects.page}
                previous={projects.previous}
                next={projects.next}
              />
            </section>
            {canWriteWork(organization.data.role) ? (
              <section className="settings-card" aria-labelledby="new-project-title">
                <h2 id="new-project-title">Create a project</h2>
                <p className="field-help">Your permissions are checked for the team you choose.</p>
                {teams.isPending ? (
                  <LoadingResource label="teams" />
                ) : teams.isError ? (
                  <ResourceError error={teams.error} retry={teams.refetch} />
                ) : teams.data.items.some((team) => !team.archivedAt) ? (
                  <ProjectForm organizationId={organizationId} teams={teams.data.items} />
                ) : (
                  <p>Create an active team before adding a project.</p>
                )}
              </section>
            ) : (
              <aside className="settings-card">
                <h2>Read-only access</h2>
                <p className="field-help">You can view work shared with your teams.</p>
              </aside>
            )}
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}

export function WorkProjectPage({
  organizationId,
  projectId,
}: {
  organizationId: string;
  projectId: string;
}) {
  const { api } = useApplication();
  const organization = useOrganization(organizationId);
  const project = useWorkResource<WorkProject>(
    organizationId,
    'project',
    `/organizations/${organizationId}/projects/${projectId}`,
  );
  return (
    <WorkspaceShell organizationId={organizationId}>
      {organization.isPending || project.isPending ? (
        <LoadingResource label="project" />
      ) : organization.isError ? (
        <ResourceError error={organization.error} retry={organization.refetch} />
      ) : project.isError ? (
        <ResourceError error={project.error} retry={project.refetch} />
      ) : (
        <>
          <div className="page-heading">
            <div>
              <p className="eyebrow">{organization.data.name} / PROJECT</p>
              <h1>{project.data.title}</h1>
              <p className="auth-description work-plain-text">
                {project.data.description || 'Your team’s tasks, together.'}
              </p>
            </div>
            <span className={project.data.archivedAt ? 'archived-badge' : 'active-badge'}>
              {project.data.archivedAt ? 'Archived' : 'Active'}
            </span>
          </div>
          <OrganizationNavigation organizationId={organizationId} current="projects" />
          <LocalLink className="work-back-link" href={`/organizations/${organizationId}/projects`}>
            ← All projects
          </LocalLink>
          {project.data.archivedAt ? (
            <p className="readonly-notice">
              This project is archived. Its tasks and comments are read-only.
            </p>
          ) : null}
          <ProjectTasks
            organizationId={organizationId}
            project={project.data}
            role={organization.data.role}
          />
          {canWriteWork(organization.data.role) ? (
            <section
              className="settings-card organization-settings"
              aria-labelledby="project-settings-title"
            >
              <h2 id="project-settings-title">Project settings</h2>
              {!project.data.archivedAt ? (
                <ProjectForm
                  key={project.data.version}
                  organizationId={organizationId}
                  teams={[]}
                  project={project.data}
                  completed={project.refetch}
                />
              ) : null}
              <div className="lifecycle-action">
                <ConfirmAction
                  key={project.data.archivedAt ? 'restore' : 'archive'}
                  label={project.data.archivedAt ? 'Restore project' : 'Archive project'}
                  title={
                    project.data.archivedAt ? 'Restore this project?' : 'Archive this project?'
                  }
                  reload={project.refetch}
                  action={async () => {
                    await api.mutate(
                      `/organizations/${organizationId}/projects/${projectId}/${project.data.archivedAt ? 'restore' : 'archive'}`,
                      'POST',
                      {},
                      { ifMatch: project.data.version },
                    );
                    await project.refetch();
                  }}
                >
                  <span>
                    {project.data.archivedAt
                      ? 'Restoration requires an active team and available project capacity.'
                      : 'Tasks and comments will remain visible but become read-only.'}
                  </span>
                </ConfirmAction>
              </div>
            </section>
          ) : null}
        </>
      )}
    </WorkspaceShell>
  );
}
