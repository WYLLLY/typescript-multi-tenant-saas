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
async function createOrganization(page: Page, name: string) {
  await page.goto('/organizations');
  await page.getByLabel('Organization name', { exact: true }).fill(name);
  await page.getByLabel('Organization slug', { exact: true }).fill(`browser-${randomUUID()}`);
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(page).toHaveURL(/\/organizations\/[a-f0-9-]{36}$/);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  return new URL(page.url()).pathname.split('/')[2]!;
}
async function mutation(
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
async function invitationToken(request: APIRequestContext, email: string) {
  let messageId = '';
  await expect
    .poll(
      async () => {
        const data = (await (
          await request.get('http://127.0.0.1:18025/api/v1/messages')
        ).json()) as { messages: { ID: string; Subject: string; To: { Address: string }[] }[] };
        messageId =
          data.messages.find(
            (m) =>
              m.Subject === 'Organization invitation' && m.To.some((to) => to.Address === email),
          )?.ID ?? '';
        return Boolean(messageId);
      },
      {
        timeout: 20000,
        message: 'The local worker must deliver the synthetic organization invitation',
      },
    )
    .toBe(true);
  const message = (await (
    await request.get(`http://127.0.0.1:18025/api/v1/message/${messageId}`)
  ).json()) as { Text: string };
  const match = message.Text.match(/#token=([\w-]{43})/);
  expect(Boolean(match), 'The local invitation must contain a usable one-time fragment').toBe(true);
  return match![1]!;
}

test('real HTTPS workspaces: four roles, invitation delivery, isolation, quotas and ownership', async ({
  browser,
  page,
  context,
  request,
  baseURL,
}) => {
  test.setTimeout(120000);
  const url = process.env.MIGRATOR_DATABASE_URL!;
  if (
    process.env.APP_MODE !== 'local' ||
    !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)
  )
    throw new Error('Requires the isolated local demo database');
  const database = new Pool({ connectionString: url });
  const password = `Synthetic-Browser-${randomUUID()}`;
  const passwordHash = await hash(password);
  const actors = ['Owner', 'Admin', 'Member', 'Viewer'].map((role) => ({
    id: randomUUID(),
    email: `workspace-${randomUUID()}@example.test`,
    name: `Synthetic ${role}`,
  }));
  const otherContexts = await Promise.all(
    actors.slice(1).map(() => browser.newContext({ baseURL, ignoreHTTPSErrors: true })),
  );
  const [adminContext, memberContext, viewerContext] = otherContexts;
  const [adminPage, memberPage, viewerPage] = await Promise.all(
    otherContexts.map((c) => c.newPage()),
  );
  const organizations: string[] = [];
  try {
    for (const actor of actors)
      await database.query(
        'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,now())',
        [actor.id, actor.email, actor.name, passwordHash],
      );
    await signIn(page, actors[0]!.email, password);
    const alpha = await createOrganization(page, 'Synthetic Alpha');
    organizations.push(alpha);
    for (const [index, role] of [
      [1, 'ADMIN'],
      [2, 'MEMBER'],
    ] as const)
      await database.query(
        'INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)',
        [alpha, actors[index]!.id, role],
      );
    await page.getByLabel('Team name', { exact: true }).fill('Alpha Delivery');
    await page.getByRole('button', { name: 'Create team', exact: true }).click();
    await expect(page.getByRole('link').filter({ hasText: 'Alpha Delivery' })).toBeVisible();
    const team = (
      (await (await context.request.get(`/api/v1/organizations/${alpha}/teams`)).json()) as {
        items: { id: string }[];
      }
    ).items[0]!.id;
    await page.getByRole('link', { name: 'Members & invitations', exact: true }).click();
    await page.getByLabel('Invitation email', { exact: true }).fill(actors[3]!.email);
    await page.getByLabel('Invitation role', { exact: true }).selectOption('VIEWER');
    await page.getByRole('button', { name: 'Send invitation', exact: true }).click();
    await expect(page.getByText(actors[3]!.email, { exact: true })).toBeVisible();
    const token = await invitationToken(request, actors[3]!.email);
    await signIn(viewerPage!, actors[3]!.email, password);
    const beta = await createOrganization(viewerPage!, 'Synthetic Beta');
    organizations.push(beta);
    await viewerPage!.getByLabel('Team name', { exact: true }).fill('Private Beta Team');
    await viewerPage!.getByRole('button', { name: 'Create team', exact: true }).click();
    await expect(
      viewerPage!.getByRole('link').filter({ hasText: 'Private Beta Team' }),
    ).toBeVisible();
    const betaTeam = (
      (await (await viewerContext!.request.get(`/api/v1/organizations/${beta}/teams`)).json()) as {
        items: { id: string }[];
      }
    ).items[0]!.id;
    await viewerPage!.goto('/invitations/accept');
    await viewerPage!.evaluate((value) => {
      location.hash = new URLSearchParams({ token: value }).toString();
    }, token);
    await expect(viewerPage!).toHaveURL('/invitations/accept');
    expect(
      (
        await database.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2', [
          alpha,
          actors[3]!.id,
        ])
      ).rowCount,
    ).toBe(0);
    await viewerPage!.getByRole('button', { name: 'Accept invitation', exact: true }).click();
    await expect(viewerPage!).toHaveURL(`/organizations/${alpha}`);
    await expect(
      viewerPage!.getByRole('heading', { name: 'Synthetic Alpha', exact: true }),
    ).toBeVisible();
    await expect(viewerPage!.getByRole('button', { name: 'Create team', exact: true })).toHaveCount(
      0,
    );
    expect(
      (
        await mutation(viewerContext!.request, baseURL!, `/organizations/${alpha}/teams`, {
          name: 'Forbidden viewer team',
        })
      ).status(),
    ).toBe(403);
    await viewerPage!.getByLabel('Switch organization', { exact: true }).selectOption(beta);
    await expect(
      viewerPage!.getByRole('heading', { name: 'Synthetic Beta', exact: true }),
    ).toBeVisible();
    await expect(viewerPage!.getByText('Alpha Delivery', { exact: true })).toHaveCount(0);
    await viewerPage!.getByLabel('Switch organization', { exact: true }).selectOption(alpha);
    await expect(
      viewerPage!.getByRole('heading', { name: 'Synthetic Alpha', exact: true }),
    ).toBeVisible();
    await expect(viewerPage!.getByText('Private Beta Team', { exact: true })).toHaveCount(0);
    await page.goto(`/organizations/${alpha}/teams/${team}`);
    await page.getByLabel('Member to add', { exact: true }).selectOption(actors[3]!.id);
    await page.getByRole('button', { name: 'Add member', exact: true }).click();
    await expect(page.getByRole('strong').filter({ hasText: 'Synthetic Viewer' })).toBeVisible();
    await signIn(adminPage!, actors[1]!.email, password);
    await adminPage!.goto(`/organizations/${alpha}`);
    await adminPage!.getByLabel('Team name', { exact: true }).fill('Admin Operations');
    await adminPage!.getByRole('button', { name: 'Create team', exact: true }).click();
    await expect(
      adminPage!.getByRole('link').filter({ hasText: 'Admin Operations' }),
    ).toBeVisible();
    expect((await adminContext!.request.get(`/api/v1/organizations/${beta}`)).status()).toBe(404);
    expect(
      (await context.request.get(`/api/v1/organizations/${alpha}/teams/${betaTeam}`)).status(),
    ).toBe(404);
    expect(
      (
        await mutation(
          adminContext!.request,
          baseURL!,
          `/organizations/${alpha}/ownership-transfer`,
          { userId: actors[2]!.id },
          'POST',
          1,
        )
      ).status(),
    ).toBe(403);
    expect(
      (
        await mutation(
          adminContext!.request,
          baseURL!,
          `/organizations/${alpha}/members/${actors[2]!.id}`,
          { role: 'ADMIN' },
          'PATCH',
          1,
        )
      ).status(),
    ).toBe(403);
    await signIn(memberPage!, actors[2]!.email, password);
    await memberPage!.goto(`/organizations/${alpha}/members`);
    await expect(
      memberPage!.getByRole('heading', { name: 'Members & invitations', exact: true }),
    ).toBeVisible();
    await expect(memberPage!.getByLabel('Invitation email', { exact: true })).toHaveCount(0);
    await expect(memberPage!.getByText(actors[0]!.email, { exact: true })).toHaveCount(0);
    const memberDirectory = (await (
      await memberContext!.request.get(`/api/v1/organizations/${alpha}/members`)
    ).json()) as { items: Record<string, unknown>[] };
    expect(memberDirectory.items).toHaveLength(4);
    expect(memberDirectory.items.every((m) => !('email' in m))).toBe(true);
    expect(
      (
        await mutation(memberContext!.request, baseURL!, `/organizations/${alpha}/teams`, {
          name: 'Forbidden member team',
        })
      ).status(),
    ).toBe(403);
    await page.goto(`/organizations/${alpha}`);
    await page.getByLabel('Team name', { exact: true }).fill('Over quota');
    await page.getByRole('button', { name: 'Create team', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'current plan limit' })).toBeVisible();
    await page.goto(`/organizations/${alpha}/teams/${team}`);
    await page.getByRole('button', { name: 'Archive team', exact: true }).click();
    const archive = page.getByRole('dialog', { name: 'Archive this team?' });
    await archive.getByRole('button', { name: 'Archive team', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Restore team', exact: true })).toBeVisible();
    const events = await database.query<{ action: string }>(
      'SELECT action FROM audit_events WHERE organization_id=$1',
      [alpha],
    );
    expect(events.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'organization.created',
        'team.created',
        'invitation.created',
        'invitation.accepted',
        'team.member_added',
        'team.archived',
      ]),
    );
    expect(
      (
        await mutation(
          context.request,
          baseURL!,
          `/organizations/${alpha}/ownership-transfer`,
          { userId: actors[2]!.id },
          'POST',
          1,
        )
      ).status(),
    ).toBe(403);
    await page.goto('/account');
    await page.getByLabel('Current password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Confirm password', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Identity confirmed' })).toBeVisible();
    await page.goto(`/organizations/${alpha}/members`);
    await page.getByLabel('New owner', { exact: true }).selectOption(actors[2]!.id);
    await page.getByRole('button', { name: 'Transfer ownership', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Transfer organization ownership?' })
      .getByRole('button', { name: 'Transfer ownership', exact: true })
      .click();
    await expect(page).toHaveURL(`/organizations/${alpha}`);
    expect(
      (await database.query('SELECT owner_user_id FROM organizations WHERE id=$1', [alpha])).rows[0]
        .owner_user_id,
    ).toBe(actors[2]!.id);
    expect(
      (
        await mutation(
          context.request,
          baseURL!,
          `/organizations/${alpha}/ownership-transfer`,
          { userId: actors[0]!.id },
          'POST',
          2,
        )
      ).status(),
    ).toBe(403);
  } finally {
    await Promise.all(otherContexts.map((c) => c.close()));
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET CONSTRAINTS ALL DEFERRED');
      // Include a workspace created before a failed navigation assertion, but
      // never select or remove fixtures belonging to another test/user.
      const owned = await client.query<{ id: string }>(
        'SELECT id FROM organizations WHERE owner_user_id=ANY($1::uuid[])',
        [actors.map((a) => a.id)],
      );
      const ids = [...new Set([...organizations, ...owned.rows.map((r) => r.id)])];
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
        await client.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [ids]);
      await client.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [ids]);
      const users = actors.map((a) => a.id);
      for (const table of ['sessions', 'one_time_tokens', 'security_events'])
        await client.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`, [users]);
      await client.query('DELETE FROM organization_creation_keys WHERE actor_id=ANY($1::uuid[])', [
        users,
      ]);
      await client.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
      await database.end();
    }
  }
});
