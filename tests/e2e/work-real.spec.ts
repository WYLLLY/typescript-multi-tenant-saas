import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { Pool } from 'pg';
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
  method = 'POST',
  version?: number,
) {
  const csrf = await request.get('/api/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  return request.fetch(`/api/v1${path}`, {
    method,
    data: body,
    headers: {
      Origin: origin,
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': randomUUID(),
      ...(version ? { 'If-Match': `"${version}"` } : {}),
    },
  });
}

// Every work request in this story uses the real browser/BFF/API. Privileged SQL
// creates and removes only isolated synthetic identity/org/team fixtures.
test('real HTTPS work: CRUD, literal text, scoped search, pagination, conflict, keyboard and archive', async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120000);
  const url = process.env.MIGRATOR_DATABASE_URL!;
  if (
    process.env.APP_MODE !== 'local' ||
    !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)
  )
    throw new Error('Requires the isolated local database');
  const db = new Pool({ connectionString: url });
  const password = `Synthetic-Work-${randomUUID()}`,
    passwordHash = await hash(password);
  const actors = ['Owner', 'Member', 'Viewer', 'Foreign'].map((name) => ({
    id: randomUUID(),
    email: `work-${randomUUID()}@example.test`,
    name: `Work ${name}`,
  }));
  const organizations: string[] = [];
  const delivery = randomUUID(),
    finance = randomUUID(),
    otherTeam = randomUUID();
  const financeProject = randomUUID(),
    foreignProject = randomUUID();
  const memberContext = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const viewerContext = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    for (const actor of actors)
      await db.query(
        'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,now())',
        [actor.id, actor.email, actor.name, passwordHash],
      );
    for (const owner of [actors[0]!, actors[3]!]) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.user_id',$1,true)", [owner.id]);
        const result = await client.query<{ id: string }>(
          "SELECT public.create_organization('Synthetic work space',$1) AS id",
          [`work-${randomUUID()}`],
        );
        organizations.push(result.rows[0]!.id);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    const [org, foreign] = organizations as [string, string];
    for (const [index, role] of [
      [1, 'MEMBER'],
      [2, 'VIEWER'],
    ] as const)
      await db.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
        org,
        actors[index]!.id,
        role,
      ]);
    for (const [id, organization, name] of [
      [delivery, org, 'Delivery'],
      [finance, org, 'Finance'],
      [otherTeam, foreign, 'Foreign team'],
    ])
      await db.query('INSERT INTO teams(id,organization_id,name) VALUES($1,$2,$3)', [
        id,
        organization,
        name,
      ]);
    for (const actor of actors.slice(0, 3))
      await db.query('INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)', [
        org,
        delivery,
        actor.id,
      ]);
    await db.query(
      "INSERT INTO projects(id,organization_id,team_id,title,description) VALUES($1,$2,$3,'Private Finance Plan','needle-budget'),($4,$5,$6,'Private Beta Roadmap','needle-beta')",
      [financeProject, org, finance, foreignProject, foreign, otherTeam],
    );
    const memberPage = await memberContext.newPage(),
      viewerPage = await viewerContext.newPage();
    await signIn(memberPage, actors[1]!.email, password);
    await signIn(viewerPage, actors[2]!.email, password);
    await signIn(page, actors[0]!.email, password);
    await page.goto(`/organizations/${org}/projects`);
    await page.getByLabel('Project title', { exact: true }).fill('Release <b>One</b>');
    await page.getByLabel('Project description', { exact: true }).fill('Public team work needle');
    await page.getByLabel('Project team', { exact: true }).selectOption(delivery);
    await page.getByRole('button', { name: 'Create project', exact: true }).click();
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/);
    const project = new URL(page.url()).pathname.split('/').at(-1)!;
    await expect(
      page.getByRole('heading', { name: 'Release <b>One</b>', exact: true }),
    ).toBeVisible();
    const taskTitle = 'Review <em>release</em>';
    await page.getByLabel('Task title', { exact: true }).fill(taskTitle);
    await page.getByLabel('Task description', { exact: true }).fill('Ship the work needle');
    await page.getByLabel('Task priority', { exact: true }).selectOption('HIGH');
    await page.getByLabel('Due date', { exact: true }).fill('2028-02-29');
    await page.getByLabel('Task assignee', { exact: true }).selectOption(actors[1]!.id);
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    await expect(page).toHaveURL(/\/tasks\/[a-f0-9-]{36}$/);
    const task = new URL(page.url()).pathname.split('/').at(-1)!;
    await expect(page.getByRole('heading', { name: taskTitle, exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: taskTitle, exact: true }).locator('em'),
    ).toHaveCount(0);
    await page.getByLabel('Comment', { exact: true }).fill('First plain-text reviewer note');
    await page.getByRole('button', { name: 'Post comment', exact: true }).click();
    await expect(
      page.getByRole('article', { name: 'Comment by Work Owner', exact: true }),
    ).toContainText('First plain-text reviewer note');
    const comment = (
      await db.query<{ id: string }>('SELECT id FROM comments WHERE task_id=$1', [task])
    ).rows[0]!.id;
    await page.getByRole('button', { name: 'Edit comment by Work Owner', exact: true }).click();
    await page.getByLabel('Edit comment', { exact: true }).fill('Revised plain-text reviewer note');
    await page.getByRole('button', { name: 'Save comment', exact: true }).click();
    await expect(page.getByLabel('Edit comment', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Revised plain-text reviewer note', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete comment by Work Owner', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Delete this comment?' })
      .getByRole('button', { name: 'Delete comment by Work Owner', exact: true })
      .click();
    await expect(page.getByText('Revised plain-text reviewer note', { exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByText('Comment removed.', { exact: true })).toBeVisible();
    const comments = (await (
      await context.request.get(`/api/v1/organizations/${org}/tasks/${task}/comments`)
    ).json()) as { items: { id: string; body: string | null }[] };
    expect(comments.items.find((c) => c.id === comment)?.body).toBeNull();

    // Change the server version without focusing another browser page: the open
    // editor must refuse its stale write and require an explicit reload.
    expect(
      (
        await mutate(
          context.request,
          baseURL!,
          `/organizations/${org}/tasks/${task}`,
          { description: 'Changed elsewhere' },
          'PATCH',
          1,
        )
      ).status(),
    ).toBe(200);
    await page.getByLabel('Task description', { exact: true }).fill('My stale edit');
    await page.getByRole('button', { name: 'Save task', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This item changed' })).toBeVisible();
    await page.getByRole('button', { name: 'Reload latest', exact: true }).click();
    await expect(page.getByLabel('Task description', { exact: true })).toHaveValue(
      'Changed elsewhere',
    );
    await page.getByLabel('Task description', { exact: true }).fill('Accepted fresh edit');
    await page.getByRole('button', { name: 'Save task', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await db.query('SELECT version FROM tasks WHERE id=$1', [task])).rows[0].version,
      )
      .toBe(3);

    for (let i = 0; i < 6; i++)
      expect(
        (
          await mutate(
            context.request,
            baseURL!,
            `/organizations/${org}/projects/${project}/tasks`,
            { title: `Batch task ${i}`, description: 'Batch needle' },
          )
        ).status(),
      ).toBe(201);
    await page.goto(`/organizations/${org}/projects/${project}`);
    await page.getByLabel('Search tasks', { exact: true }).fill('Batch');
    await page.getByLabel('Tasks per page', { exact: true }).selectOption('5');
    await page.getByRole('button', { name: 'Apply task filters', exact: true }).click();
    const batchLinks = page.getByRole('link').filter({ hasText: /Batch task \d/ });
    await expect(batchLinks).toHaveCount(5);
    const first = await batchLinks.allTextContents();
    expect(first).toHaveLength(5);
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    const nextLinks = page.getByRole('link').filter({ hasText: /Batch task \d/ });
    await expect(nextLinks).toHaveCount(1);
    const second = await nextLinks.allTextContents();
    expect(new Set([...first, ...second]).size).toBe(6);
    await page.goto(`/organizations/${org}/projects/${project}`);
    await page.getByRole('button', { name: 'Kanban view', exact: true }).click();
    const status = page.getByRole('button', { name: `Move ${taskTitle} to Done`, exact: true });
    await status.focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(
        async () => (await db.query('SELECT status FROM tasks WHERE id=$1', [task])).rows[0].status,
      )
      .toBe('DONE');

    await memberPage.goto(`/organizations/${org}/projects`);
    await memberPage.getByLabel('Search projects', { exact: true }).fill('needle');
    await memberPage.getByRole('button', { name: 'Apply project filters', exact: true }).click();
    await expect(
      memberPage.getByRole('link').filter({ hasText: 'Release <b>One</b>' }),
    ).toBeVisible();
    await expect(memberPage.getByText('Private Finance Plan', { exact: true })).toHaveCount(0);
    expect(
      (
        await memberContext.request.get(`/api/v1/organizations/${org}/projects/${financeProject}`)
      ).status(),
    ).toBe(404);
    expect(
      (
        await context.request.get(`/api/v1/organizations/${org}/projects/${foreignProject}`)
      ).status(),
    ).toBe(404);
    const deniedSearch = (await (
      await memberContext.request.get(
        `/api/v1/organizations/${org}/tasks?q=needle&teamId=${finance}`,
      )
    ).json()) as { items: unknown[] };
    expect(deniedSearch.items).toEqual([]);
    await viewerPage.goto(`/organizations/${org}/tasks/${task}`);
    await expect(viewerPage.getByRole('heading', { name: taskTitle, exact: true })).toBeVisible();
    await expect(viewerPage.getByRole('button', { name: 'Save task', exact: true })).toHaveCount(0);
    expect(
      (
        await mutate(
          viewerContext.request,
          baseURL!,
          `/organizations/${org}/tasks/${task}`,
          { status: 'TODO' },
          'PATCH',
          4,
        )
      ).status(),
    ).toBe(403);

    await page.goto(`/organizations/${org}/projects/${project}`);
    await page.getByRole('button', { name: 'Archive project', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Archive this project?' })
      .getByRole('button', { name: 'Archive project', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Restore project', exact: true })).toBeVisible();
    expect(
      (
        await mutate(
          context.request,
          baseURL!,
          `/organizations/${org}/tasks/${task}`,
          { status: 'TODO' },
          'PATCH',
          4,
        )
      ).status(),
    ).toBe(409);
    await page.getByRole('button', { name: 'Restore project', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Restore this project?' })
      .getByRole('button', { name: 'Restore project', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Archive project', exact: true })).toBeVisible();
    await page.goto(`/organizations/${org}/tasks/${task}`);
    await page.getByRole('button', { name: 'Delete task', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Delete this task?' })
      .getByRole('button', { name: 'Delete task', exact: true })
      .click();
    await expect(page).toHaveURL(`/organizations/${org}/projects/${project}`);
    expect((await context.request.get(`/api/v1/organizations/${org}/tasks/${task}`)).status()).toBe(
      404,
    );
    expect(
      (await context.request.get(`/api/v1/organizations/${org}/tasks/${task}/comments`)).status(),
    ).toBe(404);
    const actions = (
      await db.query<{ action: string }>(
        'SELECT action FROM audit_events WHERE organization_id=$1',
        [org],
      )
    ).rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'project.created',
        'task.created',
        'task.updated',
        'comment.created',
        'comment.updated',
        'comment.deleted',
        'project.archived',
        'project.restored',
        'task.deleted',
      ]),
    );
  } finally {
    await memberContext.close();
    await viewerContext.close();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET CONSTRAINTS ALL DEFERRED');
      for (const table of [
        'organization_creation_keys',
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
      ])
        await client.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [
          organizations,
        ]);
      await client.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [organizations]);
      const users = actors.map((a) => a.id);
      for (const table of ['sessions', 'one_time_tokens', 'security_events'])
        await client.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`, [users]);
      await client.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
      await db.end();
    }
  }
});
