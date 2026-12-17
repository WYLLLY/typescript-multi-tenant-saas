import { expect, test, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type {
  Dashboard,
  AdminDashboard,
  AuditEvent,
} from '../../apps/web/src/client/insights-types';

// Explicit synthetic UI contract responses; real BFF/API/PostgreSQL evidence is separate.
const org = 'c1111111-1111-4111-8111-111111111111';
const otherOrg = 'c2222222-2222-4222-8222-222222222222';
const user = 'a1111111-1111-4111-8111-111111111111';
const session = 'a2222222-2222-4222-8222-222222222222';
const task = 'd1111111-1111-4111-8111-111111111111';
const billing: Dashboard['billing'] = {
  mode: 'SIMULATION',
  plan: 'PRO',
  growthAllowed: true,
  reason: null,
  limits: { members: 50, teams: 20, projects: 100 },
  graceEndsAt: null,
  staleAt: null,
};
const dashboard: Dashboard = {
  asOf: '2026-12-04T10:00:00.000Z',
  scope: 'VISIBLE_WORK',
  totals: { projects: 2, tasks: 9, overdueTasks: 3, assignedToMe: 7 },
  taskStatuses: { TODO: 4, IN_PROGRESS: 3, DONE: 2 },
  myTasks: [
    {
      id: task,
      projectId: task,
      title: 'Review synthetic specification',
      status: 'TODO',
      priority: 'HIGH',
      dueDate: '2026-12-03',
    },
  ],
  billing,
};
async function identity(context: BrowserContext, role = 'OWNER') {
  await context.route('**/api/v1/me', (r) =>
    r.fulfill({
      json: {
        id: user,
        publicSessionId: session,
        email: 'synthetic@example.test',
        displayName: 'Synthetic User',
      },
    }),
  );
  const items = [org, otherOrg].map((id, i) => ({
    id,
    name: i ? 'Beta Studio' : 'Alpha Studio',
    slug: i ? 'beta-studio' : 'alpha-studio',
    ownerUserId: user,
    role,
    version: 1,
  }));
  await context.route('**/api/v1/me/organizations', (r) => r.fulfill({ json: { items } }));
  for (const item of items)
    await context.route(`**/api/v1/organizations/${item.id}`, (r) => r.fulfill({ json: item }));
}

test('authenticated dashboard entry renders the required heading', async ({ page, context }) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
    r.fulfill({ json: dashboard }),
  );
  await page.goto(`/organizations/${org}/dashboard`);
  await expect(page.getByRole('heading', { name: 'My dashboard', exact: true })).toBeVisible();
});

const administration: AdminDashboard = {
  asOf: dashboard.asOf,
  scope: 'ORGANIZATION',
  taskStatuses: dashboard.taskStatuses,
  billing,
  totals: {
    members: 8,
    pendingInvitations: 2,
    activeTeams: 4,
    activeProjects: 6,
    activeTasks: 20,
    overdueTasks: 3,
  },
};
const event: AuditEvent = {
  id: task,
  createdAt: '2026-01-15T10:00:00.123456Z',
  actorType: 'USER',
  actorId: user,
  action: 'task.created',
  resourceType: 'task',
  resourceId: task,
};

test('visible totals, open assignments, UTC meaning and confirmed Pro summary are rendered', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
    r.fulfill({ json: dashboard }),
  );
  await page.goto(`/organizations/${org}/dashboard`);
  for (const [label, count] of [
    ['Visible projects', 2],
    ['Visible tasks', 9],
    ['Overdue tasks', 3],
    ['Assigned to me', 7],
  ] as const) {
    await expect(
      page
        .locator('.insight-statistics > div')
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator('dd'),
    ).toHaveText(String(count));
  }
  await expect(page.getByRole('link', { name: 'Review synthetic specification' })).toHaveAttribute(
    'href',
    `/organizations/${org}/tasks/${task}`,
  );
  await expect(page.getByText(/before 2026-12-04 in UTC/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Current plan: Pro' })).toBeVisible();
  await expect(page.getByText('SIMULATION · No payment', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /checkout|payment/i })).toHaveCount(0);
});

for (const role of ['MEMBER', 'VIEWER'])
  test(`${role} sees personal navigation without administration or audit`, async ({
    page,
    context,
  }) => {
    await identity(context, role);
    await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
      r.fulfill({ json: dashboard }),
    );
    await page.goto(`/organizations/${org}/dashboard`);
    await expect(page.getByRole('heading', { name: 'My dashboard' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Audit log', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'My dashboard', exact: true })).toBeVisible();
  });

test('admin dashboard renders organization-only totals', async ({ page, context }) => {
  await identity(context, 'ADMIN');
  await context.route(`**/api/v1/organizations/${org}/admin-dashboard`, (r) =>
    r.fulfill({ json: administration }),
  );
  await page.goto(`/organizations/${org}/admin`);
  await expect(page.getByRole('heading', { name: 'Organization dashboard' })).toBeVisible();
  for (const [label, count] of [
    ['Members', 8],
    ['Pending invitations', 2],
    ['Active teams', 4],
    ['Active projects', 6],
    ['Active tasks', 20],
  ] as const) {
    await expect(
      page
        .locator('.insight-statistics > div')
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator('dd'),
    ).toHaveText(String(count));
  }
});

for (const route of ['admin', 'audit'])
  test(`server denial of direct ${route} route reveals no private results`, async ({
    page,
    context,
  }) => {
    await identity(context, 'MEMBER');
    await context.route(
      `**/api/v1/organizations/${org}/${route === 'admin' ? 'admin-dashboard' : 'audit-events*'}`,
      (r) => r.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }),
    );
    await page.goto(`/organizations/${org}/${route}`);
    await expect(page.locator('main').getByRole('alert')).toContainText(
      'Only organization owners and administrators',
    );
    await expect(page.locator('.insight-statistics, .insight-audit-table')).toHaveCount(0);
  });

test('audit exact filters, next/first pagination and filter reset bind every request', async ({
  page,
  context,
}) => {
  await identity(context);
  const queries: URLSearchParams[] = [];
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) => {
    const query = new URL(r.request().url()).searchParams;
    queries.push(query);
    return r.fulfill({
      json: {
        items: [{ ...event, action: query.has('cursor') ? 'task.updated' : 'task.created' }],
        nextCursor: query.has('cursor') ? null : 'synthetic_cursor',
      },
    });
  });
  await page.goto(`/organizations/${org}/audit`);
  await expect(page.getByRole('table', { name: 'Audit events' })).toBeVisible();
  await page.getByLabel('Exact action', { exact: true }).fill('task.created');
  await page.getByLabel('Resource type', { exact: true }).fill('task');
  await page.getByLabel('Actor type', { exact: true }).selectOption('USER');
  await page.getByLabel('From date (UTC)').fill('2026-01-15');
  await page.getByLabel('To date (UTC)').fill('2026-01-15');
  await page.getByLabel('Events per page').selectOption('5');
  await page.getByRole('button', { name: 'Apply audit filters' }).click();
  await expect
    .poll(() => Object.fromEntries(queries.at(-1)!))
    .toEqual({
      action: 'task.created',
      resourceType: 'task',
      actorType: 'USER',
      fromDate: '2026-01-15',
      toDate: '2026-01-15',
      limit: '5',
    });
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Task updated', { exact: true })).toBeVisible();
  expect(queries.at(-1)?.get('cursor')).toBe('synthetic_cursor');
  await page.getByRole('button', { name: 'First page', exact: true }).click();
  await expect(page.getByText('Task created', { exact: true })).toBeVisible();
  expect(queries.at(-1)?.has('cursor')).toBe(false);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Task updated', { exact: true })).toBeVisible();
  await page.getByLabel('Actor type', { exact: true }).selectOption('SYSTEM');
  await page.getByRole('button', { name: 'Apply audit filters' }).click();
  await expect.poll(() => queries.at(-1)?.get('actorType')).toBe('SYSTEM');
  expect(queries.at(-1)?.has('cursor')).toBe(false);
  await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect.poll(() => Object.fromEntries(queries.at(-1)!)).toEqual({ limit: '25' });
});

test('audit renders literal unknown actions without private response extras or actor names', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) =>
    r.fulfill({
      json: {
        items: [
          {
            ...event,
            action: 'synthetic.unknown',
            actorType: 'SYSTEM',
            actorId: null,
            summary: { password: 'NEVER_RENDER_SYNTHETIC' },
            email: 'hidden@example.test',
          },
          { ...event, id: otherOrg, action: '__proto__' },
        ],
        nextCursor: null,
      },
    }),
  );
  await page.goto(`/organizations/${org}/audit`);
  const table = page.getByRole('table', { name: 'Audit events' });
  await expect(table.getByText('synthetic.unknown', { exact: true }).first()).toBeVisible();
  await expect(table.getByText('__proto__', { exact: true }).first()).toBeVisible();
  await expect(table.getByText('System', { exact: true })).toBeVisible();
  await expect(page.getByText(/NEVER_RENDER_SYNTHETIC|hidden@example.test/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
});

test('empty assignment and stale growth notices preserve existing work', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
    r.fulfill({
      json: {
        ...dashboard,
        myTasks: [],
        billing: {
          ...billing,
          growthAllowed: false,
          reason: 'BILLING_STALE',
          graceEndsAt: '2026-12-05T00:00:00.000Z',
        },
      },
    }),
  );
  await page.goto(`/organizations/${org}/dashboard`);
  await expect(page.getByText('No open tasks are assigned to you.')).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'Growth is paused. Existing work is preserved.',
  );
  await expect(page.getByText(/Grace period ends/)).toBeVisible();
});

test('audit unavailable retry recovers to explicit empty results', async ({ page, context }) => {
  await identity(context);
  let unavailable = true;
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) =>
    unavailable
      ? r.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
      : r.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.goto(`/organizations/${org}/audit`);
  await expect(page.locator('main').getByRole('alert')).toContainText('temporarily unavailable');
  unavailable = false;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('No audit events match these filters.');
});

test('server rejects reversed dates and applying corrected filters recovers', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) => {
    const query = new URL(r.request().url()).searchParams;
    return query.get('fromDate') === '2026-02-01'
      ? r.fulfill({ status: 422, json: { code: 'INVALID_FILTER' } })
      : r.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.goto(`/organizations/${org}/audit`);
  await page.getByLabel('From date (UTC)').fill('2026-02-01');
  await page.getByLabel('To date (UTC)').fill('2026-01-15');
  await page.getByRole('button', { name: 'Apply audit filters' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('invalid or expired');
  await page.getByLabel('From date (UTC)').fill('2026-01-15');
  await page.getByRole('button', { name: 'Apply audit filters' }).click();
  await expect(page.getByRole('status')).toHaveText('No audit events match these filters.');
});

test('unavailable organization response cannot render dashboard totals', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
    r.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
  );
  await page.goto(`/organizations/${org}/dashboard`);
  await expect(page.locator('main').getByRole('alert')).toContainText(
    'not available to your account',
  );
  await expect(page.locator('.insight-statistics')).toHaveCount(0);
});

test('switching organization cancels a delayed old dashboard before new totals render', async ({
  page,
  context,
}) => {
  await identity(context);
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered = false;
  await context.route(`**/api/v1/organizations/${org}/dashboard`, async (r) => {
    entered = true;
    await barrier;
    await r
      .fulfill({
        json: { ...dashboard, myTasks: [{ ...dashboard.myTasks[0]!, title: 'OLD_ORG_PRIVATE' }] },
      })
      .catch(() => undefined);
  });
  await context.route(`**/api/v1/organizations/${otherOrg}/dashboard`, (r) =>
    r.fulfill({ json: { ...dashboard, totals: { ...dashboard.totals, tasks: 42 }, myTasks: [] } }),
  );
  await context.route(`**/api/v1/organizations/${otherOrg}/teams`, (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.goto(`/organizations/${org}/dashboard`);
  await expect.poll(() => entered).toBe(true);
  await page.getByLabel('Switch organization').selectOption(otherOrg);
  await expect(page).toHaveURL(new RegExp(`/organizations/${otherOrg}$`));
  release();
  await page.getByRole('link', { name: 'My dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My dashboard' })).toBeVisible();
  await expect(page.getByText('OLD_ORG_PRIVATE')).toHaveCount(0);
  await expect(
    page
      .locator('.insight-statistics > div')
      .filter({ has: page.getByText('Visible tasks', { exact: true }) })
      .locator('dd'),
  ).toHaveText('42');
});

test('foreground principal change rejects delayed dashboard data and replaces the document', async ({
  page,
  context,
}) => {
  await identity(context);
  let principalChanged = false;
  await context.route('**/api/v1/me', (r) =>
    r.fulfill({
      json: {
        id: principalChanged ? otherOrg : user,
        publicSessionId: principalChanged ? otherOrg : session,
        email: 'synthetic@example.test',
        displayName: principalChanged ? 'New Synthetic User' : 'Synthetic User',
      },
    }),
  );
  await context.route('**/api/v1/auth/sessions', (r) => r.fulfill({ json: { items: [] } }));
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered = false;
  await context.route(`**/api/v1/organizations/${org}/dashboard`, async (r) => {
    entered = true;
    await barrier;
    await r
      .fulfill({
        json: {
          ...dashboard,
          myTasks: [{ ...dashboard.myTasks[0]!, title: 'OLD_PRINCIPAL_PRIVATE' }],
        },
      })
      .catch(() => undefined);
  });
  await page.goto(`/organizations/${org}/dashboard`);
  await expect.poll(() => entered).toBe(true);
  principalChanged = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/\/account$/);
  release();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await expect(page.getByText('OLD_PRINCIPAL_PRIVATE')).toHaveCount(0);
  await expect(page.getByText('New Synthetic User', { exact: true })).toBeVisible();
});

test('browser back rechecks the principal before showing prior audit content', async ({
  page,
  context,
}) => {
  await identity(context);
  let revoked = false;
  let rechecks = 0;
  await context.route('**/api/v1/me', (r) => {
    if (revoked) {
      rechecks++;
      return r.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    return r.fulfill({
      json: {
        id: user,
        publicSessionId: session,
        email: 'synthetic@example.test',
        displayName: 'Synthetic User',
      },
    });
  });
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) =>
    r.fulfill({
      json: { items: [{ ...event, action: 'synthetic.back_private' }], nextCursor: null },
    }),
  );
  await page.goto(`/organizations/${org}/audit`);
  await expect(page.getByRole('table', { name: 'Audit events' })).toBeVisible();
  await page.goto('/login');
  revoked = true;
  // The session guard can replace the historical navigation before its load completes.
  await page.goBack().catch((error: unknown) => {
    if (!(error instanceof Error) || !error.message.includes('net::ERR_ABORTED')) throw error;
  });
  await expect.poll(() => rechecks).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('synthetic.back_private')).toHaveCount(0);
});

test('an old audit tab clears private content after a same-origin session-change announcement', async ({
  page,
  context,
}) => {
  await identity(context);
  await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) =>
    r.fulfill({
      json: { items: [{ ...event, action: 'synthetic.oldtab_private' }], nextCursor: null },
    }),
  );
  await context.route('**/api/v1/auth/sessions', (r) => r.fulfill({ json: { items: [] } }));
  await page.goto(`/organizations/${org}/audit`);
  await expect(page.getByRole('table', { name: 'Audit events' })).toBeVisible();
  const sender = await context.newPage();
  // A real, same-origin document without the login page's session redirects.
  // Intercept only this page's test document; the receiver is unchanged.
  const senderUrl = new URL('/__playwright/session-change-sender', page.url()).href;
  await sender.route(senderUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Session sender</title>',
    }),
  );
  try {
    await sender.goto(senderUrl);
    await sender.evaluate(() => {
      const channel = new BroadcastChannel('workspace-auth');
      channel.postMessage({ type: 'session-changed' });
      channel.close();
    });
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
    await expect(page.getByText('synthetic.oldtab_private')).toHaveCount(0);
  } finally {
    await sender.close();
  }
});

for (const width of [360, 768, 1440])
  test(`dashboard and audit have accessible keyboard controls and no page overflow at ${width}px`, async ({
    page,
    context,
  }) => {
    await identity(context);
    await page.setViewportSize({ width, height: 900 });
    await context.route(`**/api/v1/organizations/${org}/dashboard`, (r) =>
      r.fulfill({ json: dashboard }),
    );
    await context.route(`**/api/v1/organizations/${org}/audit-events*`, (r) =>
      r.fulfill({ json: { items: [event], nextCursor: null } }),
    );
    await page.goto(`/organizations/${org}/dashboard`);
    await expect(page.getByRole('heading', { name: 'Current plan: Pro' })).toBeVisible();
    await page.screenshot({ path: `.local/m6-ui-dashboard-${width}.png`, fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Audit log', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('table', { name: 'Audit events' })).toBeVisible();
    await page.getByLabel('Exact action', { exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Resource type', { exact: true })).toBeFocused();
    await page.getByRole('region', { name: 'Audit events' }).focus();
    await expect(page.getByRole('region', { name: 'Audit events' })).toBeFocused();
    await page.screenshot({ path: `.local/m6-ui-audit-${width}.png`, fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
