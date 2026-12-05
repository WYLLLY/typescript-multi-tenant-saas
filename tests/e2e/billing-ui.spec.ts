import { expect, test, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// UI contract scenarios use explicit simulated API responses. The parent
// verifies the actual local provider/BFF/API/PostgreSQL worker flow separately.
const org = 'c1111111-1111-4111-8111-111111111111';
const owner = 'a1111111-1111-4111-8111-111111111111';
const operationId = 'c2222222-2222-4222-8222-222222222222';
const organization = {
  id: org,
  name: 'Alpha Studio',
  slug: 'alpha-studio',
  ownerUserId: owner,
  role: 'OWNER',
  version: 1,
};
const stamp = '2026-12-04T05:00:00.000Z';
const free = {
  mode: 'SIMULATION',
  plan: 'FREE',
  status: 'free',
  growthAllowed: true,
  reason: null,
  limits: { members: 5, teams: 2, projects: 3 },
  graceEndsAt: null,
  staleAt: null,
  lastSyncedAt: null,
  cancelAtPeriodEnd: false,
  periodEnd: null as string | null,
  canManage: true,
  usage: { members: 1, teams: 1, projects: 0 },
  operationId: null as string | null,
};
const pro = {
  ...free,
  plan: 'PRO',
  status: 'active',
  limits: { members: 50, teams: 20, projects: 100 },
  lastSyncedAt: stamp,
  staleAt: '2026-12-05T05:00:00.000Z',
};
async function identity(context: BrowserContext, role = 'OWNER') {
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: owner,
        email: 'owner@example.test',
        displayName: 'Synthetic Owner',
        publicSessionId: 'a2222222-2222-4222-8222-222222222222',
      },
    }),
  );
  await context.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await context.route('**/api/v1/me/organizations', (route) =>
    route.fulfill({ json: { items: [{ ...organization, role }] } }),
  );
  await context.route(`**/api/v1/organizations/${org}`, (route) =>
    route.fulfill({ json: { ...organization, role } }),
  );
}

test('authenticated billing entry renders the simulation-only heading', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  await page.goto(`/organizations/${org}/billing`);
  await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('SIMULATION · No payment', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
  ).toBeVisible();
});

test('checkout waits for durable operation and confirmed projection instead of activating on a browser return', async ({
  page,
  context,
  baseURL,
}) => {
  await identity(context);
  let state = free as typeof free | typeof pro;
  let opState = 'PENDING';
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: state }));
  await context.route(`**/api/v1/organizations/${org}/billing/checkout-sessions`, async (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({});
    expect(r.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
    expect(r.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
    await r.fulfill({ status: 202, json: { operationId, state: 'PENDING' } });
  });
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({
      json: {
        operationId,
        kind: 'CHECKOUT',
        expiresAt: null,
        state: opState,
        url: 'https://untrusted.example.test/not-followed',
      },
    }),
  );
  await context.route(`**/api/v1/organizations/${org}/billing/simulation-events`, async (r) => {
    expect(r.request().postDataJSON()).toEqual({ operationId, scenario: 'CHECKOUT_SUCCESS' });
    expect(r.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
    await r.fulfill({ status: 202, json: { eventId: 'evt_sim_checkout', state: 'QUEUED' } });
  });
  await page.goto(`/organizations/${org}/billing?success=true`);
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Checkout · pending' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toHaveCount(0);
  opState = 'OPEN';
  await page.getByRole('button', { name: 'Refresh operation', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Local checkout simulator', exact: true }),
  ).toBeVisible();
  await expect(page.locator('a[href^="https://untrusted.example.test"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Simulate successful checkout', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Simulation event queued' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  state = pro;
  opState = 'COMPLETED';
  await page.getByRole('button', { name: 'Refresh billing', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
});

test('an unknown checkout stays reserved across reload without creating another intent', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...free, operationId } }),
  );
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ json: { operationId, kind: 'CHECKOUT', state: 'UNKNOWN', expiresAt: null } }),
  );
  let creates = 0;
  await context.route(`**/api/v1/organizations/${org}/billing/checkout-sessions`, (r) => {
    creates++;
    return r.fulfill({ status: 409, json: { code: 'BILLING_RESERVED' } });
  });
  await page.goto(`/organizations/${org}/billing`);
  await expect(page.getByText(/The outcome is not yet known/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
  ).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Checkout · unknown' })).toBeVisible();
  expect(creates).toBe(0);
});

test('manual unknown-outcome retries preserve the same checkout idempotency key', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  const keys: string[] = [];
  await context.route(`**/api/v1/organizations/${org}/billing/checkout-sessions`, (r) => {
    keys.push(r.request().headers()['idempotency-key'] ?? '');
    return r.fulfill({ status: 503, json: { code: 'SIMULATOR_UNAVAILABLE' } });
  });
  await page.goto(`/organizations/${org}/billing`);
  await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'local billing simulator is unavailable' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
});

test('recent password confirmation failures explain recovery without claiming payment success', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  await context.route(`**/api/v1/organizations/${org}/billing/checkout-sessions`, (r) =>
    r.fulfill({ status: 403, json: { code: 'REAUTH_REQUIRED' } }),
  );
  await page.goto(`/organizations/${org}/billing`);
  await page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Confirm your password in Account' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Confirm your password in Account', exact: true }),
  ).toHaveAttribute('href', '/account');
});

test('portal cancellation stays simulated and waits for the server to confirm Free', async ({
  page,
  context,
}) => {
  await identity(context);
  let state = pro as typeof free | typeof pro;
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: state }));
  await context.route(`**/api/v1/organizations/${org}/billing/portal-sessions`, async (r) => {
    expect(r.request().postDataJSON()).toEqual({});
    expect(r.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
    await r.fulfill({ status: 202, json: { operationId, state: 'PENDING' } });
  });
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ json: { operationId, kind: 'PORTAL', state: 'OPEN', expiresAt: null } }),
  );
  const scenes: string[] = [];
  await context.route(`**/api/v1/organizations/${org}/billing/simulation-events`, (r) => {
    const body = r.request().postDataJSON() as { operationId: string; scenario: string };
    expect(body.operationId).toBe(operationId);
    scenes.push(body.scenario);
    return r.fulfill({ status: 202, json: { eventId: 'evt_sim_cancel', state: 'QUEUED' } });
  });
  await page.goto(`/organizations/${org}/billing`);
  await page.getByRole('button', { name: 'Open simulated portal', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Local portal simulator', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Simulate cancellation now', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toBeVisible();
  await expect.poll(() => scenes).toEqual(['CANCEL_NOW']);
  await expect(
    page.getByRole('status').filter({ hasText: 'Simulation event queued' }),
  ).toBeVisible();
  state = { ...free, status: 'canceled', lastSyncedAt: '2026-12-04T05:01:00.000Z' };
  await page.getByRole('button', { name: 'Refresh billing', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('SIMULATION · No payment', { exact: true })).toBeVisible();
});

test('ordinary members see limits without operation queries or management controls', async ({
  page,
  context,
}) => {
  await identity(context, 'MEMBER');
  const { usage: _usage, operationId: _operation, ...publicState } = free;
  void _usage;
  void _operation;
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...publicState, canManage: false } }),
  );
  let operations = 0;
  await context.route(`**/api/v1/organizations/${org}/billing/operations/*`, (r) => {
    operations++;
    return r.fulfill({ status: 403, json: { code: 'FORBIDDEN' } });
  });
  await page.goto(`/organizations/${org}/billing?operation=${operationId}`);
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Open simulated portal', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('5 limit', { exact: true })).toBeVisible();
  expect(operations).toBe(0);
});

test('a stale projection freezes growth without deleting or locally downgrading the plan', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({
      json: {
        ...pro,
        growthAllowed: false,
        reason: 'BILLING_STALE',
        graceEndsAt: '2026-12-07T05:00:00.000Z',
        status: 'past_due',
      },
    }),
  );
  await page.goto(`/organizations/${org}/billing`);
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'New allocations are paused' }),
  ).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Payment grace ends' })).toBeVisible();
  await expect(page.getByText(/A downgrade preserves existing work/)).toBeVisible();
});

test('foreign or missing operations remain unavailable without redirects', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
  );
  await page.goto(`/organizations/${org}/billing?operation=${operationId}`);
  await expect(
    page.getByRole('alert').filter({ hasText: 'not available to your account' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Local checkout simulator', exact: true }),
  ).toHaveCount(0);
});

test('an unsupported billing mode cannot render simulation controls', async ({ page, context }) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...free, mode: 'UNSUPPORTED' } }),
  );
  await page.goto(`/organizations/${org}/billing`);
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not complete the request' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
  ).toHaveCount(0);
});

test('billing controls are keyboard usable and accessible on a narrow screen', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  let submitted = false;
  await context.route(`**/api/v1/organizations/${org}/billing/checkout-sessions`, (r) => {
    submitted = true;
    return r.fulfill({ status: 202, json: { operationId, state: 'PENDING' } });
  });
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ json: { operationId, kind: 'CHECKOUT', state: 'PENDING', expiresAt: null } }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/organizations/${org}/billing`);
  const button = page.getByRole('button', { name: 'Simulate Pro checkout', exact: true });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => submitted).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Checkout · pending' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
      ['serious', 'critical'].includes(v.impact ?? ''),
    ),
  ).toEqual([]);
  await page.screenshot({ path: '.local/m5-billing-mobile.png', fullPage: true });
});

test('a completed operation does not release a still-reserved Free subscription checkout', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...free, status: 'past_due', operationId } }),
  );
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ json: { operationId, kind: 'CHECKOUT', state: 'COMPLETED', expiresAt: null } }),
  );
  await page.goto(`/organizations/${org}/billing`);
  await expect(page.getByRole('status').filter({ hasText: 'Checkout · completed' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Free plan · simulated', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate Pro checkout', exact: true }),
  ).toBeDisabled();
});

test('a simulation-event operation is displayed without checkout or portal scenario authority', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({ json: { operationId, kind: 'SIMULATION', state: 'COMPLETED', expiresAt: null } }),
  );
  await page.goto(`/organizations/${org}/billing?operation=${operationId}`);
  await expect(
    page.getByRole('status').filter({ hasText: 'Simulation event · completed' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate successful checkout', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Simulate cancellation now', exact: true }),
  ).toHaveCount(0);
});

test('a mismatched operation response cannot render a simulation action panel', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) => r.fulfill({ json: free }));
  await context.route(`**/api/v1/organizations/${org}/billing/operations/${operationId}`, (r) =>
    r.fulfill({
      json: {
        operationId: 'd1111111-1111-4111-8111-111111111111',
        kind: 'CHECKOUT',
        expiresAt: null,
        state: 'OPEN',
      },
    }),
  );
  await page.goto(`/organizations/${org}/billing?operation=${operationId}`);
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not complete the request' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Simulate successful checkout', exact: true }),
  ).toHaveCount(0);
});

test('scheduled cancellation is shown without a local downgrade and follows confirmed reactivation', async ({
  page,
  context,
}) => {
  await identity(context);
  let cancelAtPeriodEnd = true;
  const periodEnd = '2027-01-04T05:00:00.000Z';
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...pro, cancelAtPeriodEnd, periodEnd } }),
  );
  await page.goto(`/organizations/${org}/billing`);
  const notice = page.getByRole('status').filter({ hasText: 'Cancellation is scheduled' });
  await expect(notice).toBeVisible();
  await expect(notice.locator('time')).toHaveAttribute('datetime', periodEnd);
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toBeVisible();
  cancelAtPeriodEnd = false;
  await page.getByRole('button', { name: 'Refresh billing', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Pro plan · simulated', exact: true }),
  ).toBeVisible();
});

test('scheduled cancellation without a known date never invents an expiry date', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/billing`, (r) =>
    r.fulfill({ json: { ...pro, cancelAtPeriodEnd: true, periodEnd: null } }),
  );
  await page.goto(`/organizations/${org}/billing`);
  const notice = page.getByRole('status').filter({ hasText: 'Cancellation is scheduled' });
  await expect(notice).toContainText('end of the current simulated billing period');
  await expect(notice.locator('time')).toHaveCount(0);
});
