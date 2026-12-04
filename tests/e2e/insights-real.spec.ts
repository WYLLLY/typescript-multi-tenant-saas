import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { Pool } from 'pg';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account');
}
async function mutate(
  request: APIRequestContext,
  origin: string,
  path: string,
  body: unknown,
  version: number,
) {
  const csrf = await request.get('/api/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const state = (await csrf.json()) as { csrfToken: string };
  return request.patch(`/api/v1${path}`, {
    data: body,
    headers: {
      Origin: origin,
      'X-CSRF-Token': state.csrfToken,
      'Idempotency-Key': randomUUID(),
      'If-Match': `"${version}"`,
    },
  });
}

// Every insight read crosses the actual HTTPS edge/BFF/private API. Only fixture
// provisioning/teardown uses privileged SQL; no browser response is intercepted.
test('real HTTPS insights: team-scoped dashboards, admin audit, keyset filters, billing and accessible layouts', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  const url = process.env.MIGRATOR_DATABASE_URL!;
  if (
    process.env.APP_MODE !== 'local' ||
    !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)
  )
    throw new Error('Requires the isolated local synthetic database');
  const db = new Pool({ connectionString: url });
  const password = `Synthetic-Insights-${randomUUID()}`,
    passwordHash = await hash(password);
  const actors = ['Owner', 'Admin', 'Member', 'Viewer'].map((name) => ({
    id: randomUUID(),
    email: `insights-browser-${randomUUID()}@example.test`,
    name: `Insights ${name}`,
  }));
  const orgs: string[] = [];
  const visibleTeam = randomUUID(),
    hiddenTeam = randomUUID(),
    archivedTeam = randomUUID(),
    foreignTeam = randomUUID();
  const visibleProject = randomUUID(),
    hiddenProject = randomUUID(),
    archivedProject = randomUUID(),
    archivedTeamProject = randomUUID(),
    foreignProject = randomUUID();
  const assignedTask = randomUUID();
  const otherContexts = await Promise.all(
    [0, 1, 2].map(() => browser.newContext({ baseURL, ignoreHTTPSErrors: true })),
  );
  try {
    for (const actor of actors)
      await db.query(
        'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,now())',
        [actor.id, actor.email, actor.name, passwordHash],
      );
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.user_id',$1,true)", [actors[0]!.id]);
      for (let i = 0; i < 2; i++)
        orgs.push(
          (
            await c.query<{ id: string }>(
              "SELECT public.create_organization('Synthetic insights space',$1) AS id",
              [`insights-browser-${randomUUID()}`],
            )
          ).rows[0]!.id,
        );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    const org = orgs[0]!,
      foreign = orgs[1]!;
    for (const [index, role] of [
      [1, 'ADMIN'],
      [2, 'MEMBER'],
      [3, 'VIEWER'],
    ] as const)
      await db.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
        org,
        actors[index]!.id,
        role,
      ]);
    for (const [id, organizationId, name, archived] of [
      [visibleTeam, org, 'Delivery', false],
      [hiddenTeam, org, 'Private Finance', false],
      [archivedTeam, org, 'Archived team', true],
      [foreignTeam, foreign, 'Foreign team', false],
    ] as const)
      await db.query(
        'INSERT INTO teams(id,organization_id,name,archived_at) VALUES($1,$2,$3,CASE WHEN $4 THEN now() END)',
        [id, organizationId, name, archived],
      );
    for (const actor of [actors[2]!, actors[3]!])
      await db.query('INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)', [
        org,
        visibleTeam,
        actor.id,
      ]);
    for (const [id, organizationId, teamId, title, archived] of [
      [visibleProject, org, visibleTeam, 'Visible delivery project', false],
      [hiddenProject, org, hiddenTeam, 'Private finance project', false],
      [archivedProject, org, visibleTeam, 'Archived project', true],
      [archivedTeamProject, org, archivedTeam, 'Archived parent project', false],
      [foreignProject, foreign, foreignTeam, 'Foreign project', false],
    ] as const)
      await db.query(
        'INSERT INTO projects(id,organization_id,team_id,title,archived_at) VALUES($1,$2,$3,$4,CASE WHEN $5 THEN now() END)',
        [id, organizationId, teamId, title, archived],
      );
    const today = new Date().toISOString().slice(0, 10),
      yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const tasks = [
      [
        assignedTask,
        org,
        visibleTeam,
        visibleProject,
        'Visible overdue assignment',
        'TODO',
        yesterday,
        actors[2]!.id,
        false,
      ],
      [
        randomUUID(),
        org,
        visibleTeam,
        visibleProject,
        'Visible current assignment',
        'IN_PROGRESS',
        today,
        actors[2]!.id,
        false,
      ],
      [
        randomUUID(),
        org,
        visibleTeam,
        visibleProject,
        'Visible completed assignment',
        'DONE',
        yesterday,
        actors[2]!.id,
        false,
      ],
      [
        randomUUID(),
        org,
        visibleTeam,
        visibleProject,
        'Visible unassigned task',
        'TODO',
        null,
        null,
        false,
      ],
      [
        randomUUID(),
        org,
        visibleTeam,
        visibleProject,
        'Removed task',
        'TODO',
        yesterday,
        null,
        true,
      ],
      [
        randomUUID(),
        org,
        hiddenTeam,
        hiddenProject,
        'Private finance assignment',
        'TODO',
        yesterday,
        null,
        false,
      ],
      [
        randomUUID(),
        org,
        visibleTeam,
        archivedProject,
        'Archived project task',
        'TODO',
        yesterday,
        null,
        false,
      ],
      [
        randomUUID(),
        org,
        archivedTeam,
        archivedTeamProject,
        'Archived team task',
        'TODO',
        yesterday,
        null,
        false,
      ],
      [
        randomUUID(),
        foreign,
        foreignTeam,
        foreignProject,
        'Foreign done task',
        'DONE',
        yesterday,
        null,
        false,
      ],
    ] as const;
    let number = 0;
    for (const [
      id,
      organizationId,
      teamId,
      projectId,
      title,
      status,
      due,
      assignee,
      deleted,
    ] of tasks)
      await db.query(
        'INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,status,due_date,assignee_user_id,created_by_user_id,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $11 THEN now() END)',
        [
          id,
          organizationId,
          teamId,
          projectId,
          ++number,
          title,
          status,
          due,
          assignee,
          actors[0]!.id,
          deleted,
        ],
      );
    for (const expired of [false, true])
      await db.query(
        "INSERT INTO invitations(organization_id,email,role,token_hash,expires_at,inviter_id) VALUES($1,$2,'MEMBER',$3,now()+($4::int*interval '1 day'),$5)",
        [
          org,
          `insights-invite-${randomUUID()}@example.test`,
          randomUUID(),
          expired ? -1 : 1,
          actors[0]!.id,
        ],
      );
    for (let i = 0; i < 7; i++)
      await db.query(
        "INSERT INTO audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id,created_at,summary) VALUES($1,'USER',$2,'task.created','task',$3,'2026-01-15T12:00:00.123456Z',$4::jsonb)",
        [
          org,
          actors[0]!.id,
          assignedTask,
          JSON.stringify({
            email: 'audit-private@example.test',
            token: 'SYNTHETIC_DO_NOT_RENDER',
            description: 'Private finance project',
          }),
        ],
      );
    await db.query(
      "INSERT INTO audit_events(organization_id,actor_type,action,resource_type,resource_id,summary) VALUES($1,'SYSTEM','billing.updated','organization',$1,'{}')",
      [org],
    );
    await signIn(page, actors[0]!.email, password);
    await page.goto(`/organizations/${org}/dashboard`);
    await expect(page.getByRole('heading', { name: 'My dashboard', exact: true })).toBeVisible();
    const ownerDashboard = await context.request.get(`/api/v1/organizations/${org}/dashboard`);
    expect(ownerDashboard.status()).toBe(200);
    expect(ownerDashboard.headers()['cache-control']).toContain('no-store');
    expect(await ownerDashboard.json()).toMatchObject({
      scope: 'VISIBLE_WORK',
      totals: { projects: 2, tasks: 5, overdueTasks: 2, assignedToMe: 0 },
      taskStatuses: { TODO: 3, IN_PROGRESS: 1, DONE: 1 },
      billing: { mode: 'SIMULATION', plan: 'FREE' },
    });
    await page.getByRole('link', { name: 'Administration', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Organization dashboard', exact: true }),
    ).toBeVisible();
    expect(
      await (await context.request.get(`/api/v1/organizations/${org}/admin-dashboard`)).json(),
    ).toMatchObject({
      scope: 'ORGANIZATION',
      totals: {
        members: 4,
        pendingInvitations: 1,
        activeTeams: 2,
        activeProjects: 2,
        activeTasks: 5,
        overdueTasks: 2,
      },
      billing: { mode: 'SIMULATION', plan: 'FREE' },
    });
    const [adminContext, memberContext, viewerContext] = otherContexts;
    const pages = await Promise.all(otherContexts.map((ctx) => ctx.newPage()));
    for (let i = 0; i < pages.length; i++) await signIn(pages[i]!, actors[i + 1]!.email, password);
    const adminPage = pages[0]!,
      memberPage = pages[1]!,
      viewerPage = pages[2]!;
    await adminPage.goto(`/organizations/${org}/admin`);
    await expect(
      adminPage.getByRole('heading', { name: 'Organization dashboard', exact: true }),
    ).toBeVisible();
    expect(
      (await adminContext!.request.get(`/api/v1/organizations/${org}/audit-events`)).status(),
    ).toBe(200);
    for (const [ctx, actorPage, assigned] of [
      [memberContext!, memberPage, 2],
      [viewerContext!, viewerPage, 0],
    ] as const) {
      await actorPage.goto(`/organizations/${org}/dashboard`);
      await expect(
        actorPage.getByRole('heading', { name: 'My dashboard', exact: true }),
      ).toBeVisible();
      const state = await (await ctx.request.get(`/api/v1/organizations/${org}/dashboard`)).json();
      expect(state).toMatchObject({
        totals: { projects: 1, tasks: 4, overdueTasks: 1, assignedToMe: assigned },
        taskStatuses: { TODO: 2, IN_PROGRESS: 1, DONE: 1 },
      });
      expect(JSON.stringify(state)).not.toContain('Private finance');
      expect(state.billing).not.toHaveProperty('usage');
      expect(state.billing).not.toHaveProperty('operationId');
      await expect(
        actorPage.getByRole('link', { name: 'Administration', exact: true }),
      ).toHaveCount(0);
      await expect(actorPage.getByRole('link', { name: 'Audit log', exact: true })).toHaveCount(0);
      expect((await ctx.request.get(`/api/v1/organizations/${org}/admin-dashboard`)).status()).toBe(
        403,
      );
      expect((await ctx.request.get(`/api/v1/organizations/${org}/audit-events`)).status()).toBe(
        403,
      );
      expect((await ctx.request.get(`/api/v1/organizations/${foreign}/dashboard`)).status()).toBe(
        404,
      );
    }
    await memberPage.getByRole('link', { name: 'Visible overdue assignment', exact: true }).click();
    await expect(
      memberPage.getByRole('heading', { name: 'Visible overdue assignment', exact: true }),
    ).toBeVisible();
    expect(
      await (await context.request.get(`/api/v1/organizations/${foreign}/dashboard`)).json(),
    ).toMatchObject({
      totals: { projects: 1, tasks: 1, overdueTasks: 0 },
      taskStatuses: { TODO: 0, IN_PROGRESS: 0, DONE: 1 },
    });

    // Generate a genuine domain mutation and verify its atomic audit is visible.
    const created = await mutate(
      context.request,
      baseURL!,
      `/organizations/${org}/projects/${visibleProject}`,
      {
        title: 'Dashboard audited project',
      },
      1,
    );
    expect(created.status()).toBe(200);
    const createdId = (await created.json()).id as string;
    const projectAudit = await (
      await context.request.get(`/api/v1/organizations/${org}/audit-events?action=project.updated`)
    ).json();
    expect(projectAudit.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ resourceId: createdId, actorId: actors[0]!.id }),
      ]),
    );
    await page.goto(`/organizations/${org}/audit`);
    await expect(page.getByRole('heading', { name: 'Audit log', exact: true })).toBeVisible();
    await page.getByLabel('Exact action', { exact: true }).fill('task.created');
    await page.getByLabel('Resource type', { exact: true }).fill('task');
    await page.getByLabel('From date (UTC)', { exact: true }).fill('2026-01-15');
    await page.getByLabel('To date (UTC)', { exact: true }).fill('2026-01-15');
    await page.getByLabel('Events per page', { exact: true }).selectOption('5');
    await page.getByRole('button', { name: 'Apply audit filters', exact: true }).click();
    const table = page.getByRole('table', { name: 'Audit events', exact: true });
    await expect(table.getByRole('row')).toHaveCount(6);
    for (const forbidden of [
      'SYNTHETIC_DO_NOT_RENDER',
      'audit-private@example.test',
      'Private finance project',
    ])
      await expect(table.getByText(forbidden, { exact: false })).toHaveCount(0);
    const firstRows = await table.getByRole('row').allTextContents();
    const firstIds = await table
      .locator('tbody tr')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-event-id')));
    expect(firstIds).toHaveLength(5);
    expect(firstIds.every(Boolean)).toBe(true);
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(table.getByRole('row')).toHaveCount(3);
    const nextIds = await table
      .locator('tbody tr')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-event-id')));
    expect(new Set([...firstIds, ...nextIds]).size).toBe(7);
    await page.getByRole('button', { name: 'First page', exact: true }).click();
    await expect(table.getByRole('row')).toHaveCount(6);
    expect(await table.getByRole('row').allTextContents()).toEqual(firstRows);
    expect(
      await table
        .locator('tbody tr')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-event-id'))),
    ).toEqual(firstIds);
    await page.getByLabel('Exact action', { exact: true }).fill('no.such.action');
    await page.getByRole('button', { name: 'Apply audit filters', exact: true }).click();
    await expect(
      page.getByText('No audit events match these filters.', { exact: true }),
    ).toBeVisible();

    // Real role/org navigation, with no request interception or private cache.
    await page.goto(`/organizations/${org}/dashboard`);
    await page.getByLabel('Switch organization', { exact: true }).selectOption(foreign);
    await expect(page).toHaveURL(`/organizations/${foreign}`);
    await page.getByRole('link', { name: 'My dashboard', exact: true }).click();
    await expect(page).toHaveURL(`/organizations/${foreign}/dashboard`);
    await expect(page.getByText('Private finance assignment', { exact: true })).toHaveCount(0);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/organizations/${org}/dashboard`);
      await expect(page.getByRole('heading', { name: 'My dashboard', exact: true })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      const a11y = await new AxeBuilder({ page }).analyze();
      expect(
        a11y.violations
          .filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
          .map((v) => v.id),
      ).toEqual([]);
    }
    await page.setViewportSize({ width: 360, height: 900 });
    await page.goto(`/organizations/${org}/audit`);
    await expect(table).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.getByLabel('Exact action', { exact: true }).focus();
    await page.keyboard.type('project.updated');
    await page.getByRole('button', { name: 'Apply audit filters', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(table.getByRole('row')).toHaveCount(2);
    const auditA11y = await new AxeBuilder({ page }).analyze();
    expect(
      auditA11y.violations
        .filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
        .map((v) => v.id),
    ).toEqual([]);
    await page.getByRole('link', { name: 'Billing', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
    ).toBeVisible();
  } finally {
    await Promise.all(otherContexts.map((ctx) => ctx.close()));
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET CONSTRAINTS ALL DEFERRED');
      for (const table of [
        'outbox_jobs',
        'idempotency_records',
        'comments',
        'tasks',
        'projects',
        'team_members',
        'teams',
        'invitations',
        'audit_events',
        'billing_operations',
        'billing_accounts',
        'memberships',
        'organization_creation_keys',
      ])
        await c.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [orgs]);
      await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [orgs]);
      const ids = actors.map((a) => a.id);
      for (const table of ['sessions', 'one_time_tokens', 'security_events'])
        await c.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`, [ids]);
      await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [ids]);
      await c.query('COMMIT');
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
      await db.end();
    }
  }
});
