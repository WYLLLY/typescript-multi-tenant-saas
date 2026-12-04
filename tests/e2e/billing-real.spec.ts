import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { Pool } from 'pg';
import Stripe from 'stripe';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account');
}
async function mutate(request: APIRequestContext, origin: string, path: string, body: unknown) {
  const csrf = await request.get('/api/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const state = (await csrf.json()) as { csrfToken: string };
  return request.post(`/api/v1${path}`, {
    data: body,
    headers: {
      Origin: origin,
      'X-CSRF-Token': state.csrfToken,
      'Idempotency-Key': randomUUID(),
    },
  });
}

// No response interception: browser -> HTTPS Caddy -> BFF -> private Nest,
// durable local simulator -> signed inbox -> independently running worker -> PG.
test('real HTTPS simulated billing: owner reauth, queued checkout, Pro, portal grace and preserved downgrade', async ({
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
    throw new Error('Requires the isolated synthetic local database');
  const db = new Pool({ connectionString: url });
  const password = `Synthetic-Billing-${randomUUID()}`,
    passwordHash = await hash(password);
  const actors = ['Owner', 'Member', 'Foreign'].map((name) => ({
    id: randomUUID(),
    email: `billing-browser-${randomUUID()}@example.test`,
    name,
  }));
  const orgs: string[] = [];
  const memberContext = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const eventIds: string[] = [];
  try {
    for (const actor of actors)
      await db.query(
        'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,now())',
        [actor.id, actor.email, actor.name, passwordHash],
      );
    for (const actor of [actors[0]!, actors[2]!]) {
      const c = await db.connect();
      try {
        await c.query('BEGIN');
        await c.query("SELECT set_config('app.user_id',$1,true)", [actor.id]);
        orgs.push(
          (
            await c.query<{ id: string }>(
              "SELECT public.create_organization('Synthetic billing browser',$1) AS id",
              [`billing-browser-${randomUUID()}`],
            )
          ).rows[0]!.id,
        );
        await c.query('COMMIT');
      } finally {
        c.release();
      }
    }
    const org = orgs[0]!,
      foreign = orgs[1]!;
    await db.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'MEMBER')", [
      org,
      actors[1]!.id,
    ]);
    await signIn(page, actors[0]!.email, password);
    await page.goto(`/organizations/${org}/billing`);
    await expect(
      page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('SIMULATION · No payment', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
    await expect(
      page.getByText(
        'Confirm your password in Account, then retry this simulated billing action.',
        { exact: true },
      ),
    ).toBeVisible();
    await page.goto('/account');
    await page.getByLabel('Current password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Confirm password', exact: true }).click();
    await expect(
      page.getByText('Identity confirmed for sensitive actions.', { exact: true }),
    ).toBeVisible();
    for (const name of ['First team', 'Second team'])
      expect(
        (await mutate(context.request, baseURL!, `/organizations/${org}/teams`, { name })).status(),
      ).toBe(201);
    await page.goto(`/organizations/${org}/billing`);
    const intentResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/organizations/${org}/billing/checkout-sessions`) &&
        r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
    const intent = await intentResponse;
    expect(intent.status()).toBe(202);
    const checkout = (await intent.json()) as { operationId: string; state: string };
    expect(checkout.state).toBe('PENDING');
    await expect(
      page.getByRole('button', { name: 'Simulate successful checkout', exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await expect(
      page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
    ).toBeVisible();
    expect(
      (
        await context.request.get(
          `/api/v1/organizations/${foreign}/billing/operations/${checkout.operationId}`,
        )
      ).status(),
    ).toBe(404);
    await page.getByRole('button', { name: 'Simulate successful checkout', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
    ).toBeVisible({ timeout: 20000 });
    expect(
      (
        await mutate(context.request, baseURL!, `/organizations/${org}/teams`, {
          name: 'Pro third team',
        })
      ).status(),
    ).toBe(201);
    await page.getByRole('button', { name: 'Open simulated portal', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Local portal simulator', exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Simulate payment failure', exact: true }).click();
    await expect(page.locator('.billing-status')).toContainText('past due', { timeout: 20000 });
    await expect(page.getByText(/Payment grace ends/)).toBeVisible();
    const readBilling = async () =>
      (await (await context.request.get(`/api/v1/organizations/${org}/billing`)).json()) as {
        graceEndsAt: string | null;
        lastSyncedAt: string | null;
        cancelAtPeriodEnd: boolean;
        plan: string;
        status: string;
      };
    const firstGrace = (await readBilling()).graceEndsAt;
    await expect(
      page.getByRole('button', { name: 'Simulate payment failure', exact: true }),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Simulate payment failure', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Simulate invoice paid', exact: true }),
    ).toBeEnabled({ timeout: 20000 });
    expect((await readBilling()).graceEndsAt).toBe(firstGrace);
    await page.getByRole('button', { name: 'Simulate invoice paid', exact: true }).click();
    await expect(page.locator('.billing-status')).toContainText('active', { timeout: 20000 });
    await expect(
      page.getByRole('button', { name: 'Simulate cancellation at period end', exact: true }),
    ).toBeEnabled();
    await page
      .getByRole('button', { name: 'Simulate cancellation at period end', exact: true })
      .click();
    await expect
      .poll(async () => (await readBilling()).cancelAtPeriodEnd, { timeout: 20000 })
      .toBe(true);
    await expect(page.getByText(/^Cancellation is scheduled for/)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Simulate cancellation now', exact: true }),
    ).toBeEnabled({ timeout: 20000 });
    await page.getByRole('button', { name: 'Simulate cancellation now', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
    ).toBeVisible({ timeout: 20000 });
    expect(
      (
        await db.query(
          'SELECT count(*)::int AS n FROM teams WHERE organization_id=$1 AND archived_at IS NULL',
          [org],
        )
      ).rows[0].n,
    ).toBe(3);
    expect(
      (
        await mutate(context.request, baseURL!, `/organizations/${org}/teams`, {
          name: 'Growth denied',
        })
      ).status(),
    ).toBe(409);
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, actors[1]!.email, password);
    await memberPage.goto(`/organizations/${org}/billing`);
    await expect(
      memberPage.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
    ).toBeVisible();
    await expect(
      memberPage.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
    ).toHaveCount(0);
    const memberState = await (
      await memberContext.request.get(`/api/v1/organizations/${org}/billing`)
    ).json();
    expect(memberState).not.toHaveProperty('usage');
    expect(memberState).not.toHaveProperty('operationId');
    expect(
      (
        await mutate(
          memberContext.request,
          baseURL!,
          `/organizations/${org}/billing/checkout-sessions`,
          {},
        )
      ).status(),
    ).toBe(403);

    // The only BFF bypass: exact signed synthetic raw bytes through HTTPS Caddy.
    const customer = (
      await db.query('SELECT customer_id FROM billing_accounts WHERE organization_id=$1', [org])
    ).rows[0].customer_id as string;
    const event = {
      id: `evt_sim_browser_${randomUUID().replaceAll('-', '')}`,
      object: 'event',
      account: 'acct_sim_workspace',
      livemode: false,
      created: 1,
      type: 'invoice.paid',
      data: { object: { customer, id: 'sub_sim_old_browser', object: 'subscription' } },
    };
    eventIds.push(event.id);
    const send = async (value: unknown, bad = false) => {
      const payload = typeof value === 'string' ? value : JSON.stringify(value);
      const signature = Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: process.env.SIMULATION_WEBHOOK_SECRET!,
      });
      return context.request.post('/webhooks/stripe', {
        data: payload,
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': bad ? `${signature}invalid` : signature,
        },
      });
    };
    expect((await send(event)).status()).toBe(200);
    expect((await send(event)).status()).toBe(200);
    expect((await send(event, true)).status()).toBe(400);
    expect((await send({ ...event, livemode: true })).status()).toBe(400);
    expect((await send('{')).status()).toBe(400);
    expect(
      (await db.query('SELECT count(*)::int AS n FROM webhook_inbox WHERE event_id=$1', [event.id]))
        .rows[0].n,
    ).toBe(1);
    await expect
      .poll(
        async () =>
          (await db.query('SELECT state FROM webhook_inbox WHERE event_id=$1', [event.id])).rows[0]
            .state,
      )
      .toBe('DONE');
    expect((await readBilling()).plan).toBe('FREE');
  } finally {
    await memberContext.close();
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET CONSTRAINTS ALL DEFERRED');
      // Take the same organization lock as the worker before fixture teardown.
      await c.query(
        'SELECT id FROM organizations WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [orgs],
      );
      const operations = (
        await c.query<{ id: string }>(
          'SELECT id FROM billing_operations WHERE organization_id=ANY($1::uuid[])',
          [orgs],
        )
      ).rows.map((r) => r.id);
      const customers = (
        await c.query<{ id: string }>(
          'SELECT id FROM billing_sim_customers WHERE request_key=ANY($1::text[])',
          [orgs.map((o) => `organization:${o}`)],
        )
      ).rows.map((r) => r.id);
      await c.query(
        "DELETE FROM billing_sim_requests WHERE split_part(key,':',2)=ANY($1::text[])",
        [operations],
      );
      await c.query('DELETE FROM billing_sim_sessions WHERE customer_id=ANY($1::text[])', [
        customers,
      ]);
      await c.query('DELETE FROM billing_sim_subscriptions WHERE customer_id=ANY($1::text[])', [
        customers,
      ]);
      await c.query('DELETE FROM billing_sim_customers WHERE id=ANY($1::text[])', [customers]);
      await c.query(
        'DELETE FROM webhook_inbox WHERE event_id=ANY($1::text[]) OR customer_id=ANY($2::text[])',
        [eventIds, customers],
      );
      for (const table of [
        'outbox_jobs',
        'idempotency_records',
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
      const users = actors.map((a) => a.id);
      for (const table of ['sessions', 'one_time_tokens', 'security_events'])
        await c.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`, [users]);
      await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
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
