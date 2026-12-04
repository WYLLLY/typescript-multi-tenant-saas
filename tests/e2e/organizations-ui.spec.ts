import { expect, test, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// UI contract scenarios deliberately simulate organization responses. Actual
// BFF/API/PostgreSQL/Mailpit organization journeys are verified separately.
const userId = 'a1111111-1111-4111-8111-111111111111';
const memberId = 'b1111111-1111-4111-8111-111111111111';
const organizationId = 'c1111111-1111-4111-8111-111111111111';
const otherId = 'd1111111-1111-4111-8111-111111111111';
const teamId = 'e1111111-1111-4111-8111-111111111111';
const invitationId = 'f1111111-1111-4111-8111-111111111111';
const organization = {
  id: organizationId,
  name: 'Alpha Studio',
  slug: 'alpha-studio',
  ownerUserId: userId,
  version: 1,
  role: 'OWNER',
};
const member = {
  userId: memberId,
  displayName: 'Member One',
  email: 'member@example.test',
  role: 'MEMBER',
  version: 2,
};

async function identity(context: BrowserContext, items: unknown[] = []) {
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: userId,
        email: 'owner@example.test',
        displayName: 'Synthetic Owner',
        publicSessionId: 'a2222222-2222-4222-8222-222222222222',
      },
    }),
  );
  await context.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await context.route('**/api/v1/me/organizations', (route) => route.fulfill({ json: { items } }));
}

test('authenticated organizations entry renders its heading and creation form', async ({
  page,
  context,
}) => {
  await identity(context);
  await page.goto('/organizations');
  await expect(page.getByRole('heading', { name: 'Organizations', exact: true })).toBeVisible();
  await expect(page.getByLabel('Organization name', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Organization slug', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create organization', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('No organizations yet.')).toBeVisible();
});

test('M6 plan labels do not infer a Free subscription or fixed quota outside billing', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  await context.route(`**/api/v1/organizations/${organizationId}`, (route) =>
    route.fulfill({ json: organization }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/teams`, (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/projects?*`, (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.goto('/organizations');
  await expect(page.getByRole('heading', { name: 'Organizations', exact: true })).toBeVisible();
  await expect(page.getByText('Free plan', { exact: true })).toHaveCount(0);
  await page.goto(`/organizations/${organizationId}`);
  await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
  await expect(page.getByText('Free · 2 active teams', { exact: true })).toHaveCount(0);
  await page.goto(`/organizations/${organizationId}/projects`);
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.getByText('Free · 3 active projects', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'View plan limits', exact: true })).toBeVisible();
});

test('manual creation retries keep an idempotency key until the payload changes', async ({
  page,
  context,
}) => {
  await identity(context);
  const keys: string[] = [];
  await context.route('**/api/v1/organizations', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    await route.fulfill({ status: 503, json: { code: 'UPSTREAM_FAILURE' } });
  });
  await page.goto('/organizations');
  await page.getByLabel('Organization name', { exact: true }).fill('Alpha Studio');
  await page.getByLabel('Organization slug', { exact: true }).fill('alpha-studio');
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not complete the request.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
  await page.getByLabel('Organization name', { exact: true }).fill('Another Studio');
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect.poll(() => keys.length).toBe(3);
  expect(keys[2]).not.toBe(keys[0]);
});

test('the organization overview displays a server quota conflict without pretending creation succeeded', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  await context.route(`**/api/v1/organizations/${organizationId}`, (route) =>
    route.fulfill({ json: organization }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/teams`, async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
      await route.fulfill({ status: 409, json: { code: 'QUOTA_EXCEEDED' } });
    } else await route.fulfill({ json: { items: [] } });
  });
  await page.goto(`/organizations/${organizationId}`);
  await expect(page.getByRole('heading', { name: 'Alpha Studio', exact: true })).toBeVisible();
  await page.getByLabel('Team name', { exact: true }).fill('Delivery');
  await page.getByRole('button', { name: 'Create team', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'current plan limit' })).toContainText(
    'current plan limit',
  );
  await expect(page.getByText('No teams yet.')).toBeVisible();
});

test('member role edits use versions and invitation creation uses the API contract', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  let currentMember = member;
  const invitations: unknown[] = [];
  await context.route(`**/api/v1/organizations/${organizationId}`, (route) =>
    route.fulfill({ json: organization }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/members`, (route) =>
    route.fulfill({ json: { items: [currentMember] } }),
  );
  await context.route(
    `**/api/v1/organizations/${organizationId}/members/${memberId}`,
    async (route) => {
      expect(route.request().method()).toBe('PATCH');
      expect(route.request().headers()['if-match']).toBe('"2"');
      expect(route.request().postDataJSON()).toEqual({ role: 'VIEWER' });
      currentMember = { ...member, role: 'VIEWER', version: 3 };
      await route.fulfill({ json: currentMember });
    },
  );
  await context.route(`**/api/v1/organizations/${organizationId}/invitations`, async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
      expect(route.request().postDataJSON()).toEqual({
        email: 'invitee@example.test',
        role: 'MEMBER',
      });
      const invitation = {
        id: invitationId,
        email: 'invitee@example.test',
        role: 'MEMBER',
        status: 'PENDING',
        expiresAt: '2026-12-10T12:00:00Z',
      };
      invitations.push(invitation);
      await route.fulfill({ status: 201, json: invitation });
    } else await route.fulfill({ json: { items: invitations } });
  });
  await page.goto(`/organizations/${organizationId}/members`);
  await page.getByLabel('Role for Member One', { exact: true }).selectOption('VIEWER');
  await page.getByRole('button', { name: 'Save role for Member One', exact: true }).click();
  await expect.poll(() => currentMember.version).toBe(3);
  await expect(page.getByLabel('Role for Member One', { exact: true })).toHaveValue('VIEWER');
  await page.getByLabel('Invitation email', { exact: true }).fill('invitee@example.test');
  await page.getByLabel('Invitation role', { exact: true }).selectOption('MEMBER');
  await page.getByRole('button', { name: 'Send invitation', exact: true }).click();
  await expect(page.getByText('invitee@example.test', { exact: true })).toBeVisible();
});

test('team membership and archival use explicit actions and an accessible confirmation', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  let team = { id: teamId, name: 'Delivery', archivedAt: null as string | null, version: 1 };
  const members: { userId: string; displayName: string }[] = [];
  await context.route(`**/api/v1/organizations/${organizationId}`, (route) =>
    route.fulfill({ json: organization }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/members`, (route) =>
    route.fulfill({ json: { items: [member] } }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/teams/${teamId}`, (route) =>
    route.fulfill({ json: team }),
  );
  await context.route(
    `**/api/v1/organizations/${organizationId}/teams/${teamId}/members`,
    async (route) => {
      if (route.request().method() === 'POST') {
        expect(route.request().postDataJSON()).toEqual({ userId: memberId });
        members.push({ userId: memberId, displayName: 'Member One' });
        await route.fulfill({ json: members[0] });
      } else await route.fulfill({ json: { items: members } });
    },
  );
  await context.route(
    `**/api/v1/organizations/${organizationId}/teams/${teamId}/archive`,
    async (route) => {
      expect(route.request().headers()['if-match']).toBe('"1"');
      team = { ...team, archivedAt: '2026-12-03T12:00:00Z', version: 2 };
      await route.fulfill({ json: team });
    },
  );
  await page.goto(`/organizations/${organizationId}/teams/${teamId}`);
  await page.getByLabel('Member to add', { exact: true }).selectOption(memberId);
  await page.getByRole('button', { name: 'Add member', exact: true }).click();
  await expect(page.getByText('Member One', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Archive team', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Archive this team?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Archive team', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore team', exact: true })).toBeVisible();
});

test('invitation landing removes the fragment and asks for sign-in without storing it after a 401', async ({
  page,
  context,
}) => {
  await identity(context);
  let posted = false;
  await context.route('**/api/v1/invitations/accept', async (route) => {
    posted = true;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({
      token: 'synthetic-invitation-token-for-ui-tests',
    });
    await route.fulfill({ status: 401, json: { code: 'SESSION_REQUIRED' } });
  });
  await page.goto('/invitations/accept#token=synthetic-invitation-token-for-ui-tests');
  await expect(
    page.getByRole('heading', { name: 'Join an organization', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL('/invitations/accept');
  expect(posted).toBe(false);
  await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sign in with the email' })).toContainText(
    'Sign in with the email',
  );
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    'synthetic-invitation-token',
  );
});

test('stale organization edits require a fresh version before the user retries', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  let current = organization;
  await context.route(`**/api/v1/organizations/${organizationId}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      expect(route.request().headers()['if-match']).toBe('"1"');
      current = { ...organization, name: 'Updated elsewhere', version: 2 };
      await route.fulfill({ status: 412, json: { code: 'VERSION_CONFLICT' } });
    } else await route.fulfill({ json: current });
  });
  await context.route(`**/api/v1/organizations/${organizationId}/teams`, (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.goto(`/organizations/${organizationId}`);
  await page.getByLabel('Organization name', { exact: true }).fill('My stale change');
  await page.getByRole('button', { name: 'Save organization', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This item changed.' })).toContainText(
    'changed',
  );
  await page.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await expect(page.getByLabel('Organization name', { exact: true })).toHaveValue(
    'Updated elsewhere',
  );
});

test('switching organizations cannot apply a delayed response from the previous workspace', async ({
  page,
  context,
}) => {
  const beta = { ...organization, id: otherId, name: 'Beta Studio', slug: 'beta-studio' };
  await identity(context, [organization, beta]);
  let started: (() => void) | undefined;
  let release: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route(`**/api/v1/organizations/${organizationId}`, (route) =>
    route.fulfill({ json: organization }),
  );
  await context.route(`**/api/v1/organizations/${organizationId}/teams`, async (route) => {
    started?.();
    await delayed;
    await route
      .fulfill({
        json: { items: [{ id: teamId, name: 'Private Alpha Team', archivedAt: null, version: 1 }] },
      })
      .catch(() => undefined);
  });
  await context.route(`**/api/v1/organizations/${otherId}`, (route) =>
    route.fulfill({ json: beta }),
  );
  await context.route(`**/api/v1/organizations/${otherId}/teams`, (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.goto(`/organizations/${organizationId}`);
  await expect(page.getByRole('heading', { name: 'Alpha Studio', exact: true })).toBeVisible();
  await waiting;
  await page.getByLabel('Switch organization', { exact: true }).selectOption(otherId);
  await expect(page.getByRole('heading', { name: 'Beta Studio', exact: true })).toBeVisible();
  release?.();
  await expect(page.getByText('No teams yet.')).toBeVisible();
  await expect(page.getByText('Private Alpha Team', { exact: true })).toHaveCount(0);
});

test('organization screens fit mobile and pass serious automated accessibility checks', async ({
  page,
  context,
}) => {
  await identity(context, [organization]);
  await page.goto('/organizations');
  await expect(page.getByRole('heading', { name: 'Organizations', exact: true })).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter((item) =>
      ['serious', 'critical'].includes(item.impact ?? ''),
    ),
  ).toEqual([]);
  await page.screenshot({ path: '.local/m3-organizations.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: '.local/m3-organizations-mobile.png', fullPage: true });
});
