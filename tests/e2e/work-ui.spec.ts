import { expect, test, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// UI contracts deliberately simulate work responses. Parent verifies real
// HTTPS BFF/API/PostgreSQL work journeys separately.
const org = 'c1111111-1111-4111-8111-111111111111';
const user = 'a1111111-1111-4111-8111-111111111111';
const team = 'e1111111-1111-4111-8111-111111111111';
const projectId = 'c2222222-2222-4222-8222-222222222222';
const taskId = 'c3333333-3333-4333-8333-333333333333';
const commentId = 'c4444444-4444-4444-8444-444444444444';
const stamp = '2026-12-03T12:00:00.000Z';
const organization = {
  id: org,
  name: 'Alpha Studio',
  slug: 'alpha-studio',
  ownerUserId: user,
  role: 'OWNER',
  version: 1,
};
const project = {
  id: projectId,
  organizationId: org,
  teamId: team,
  title: 'Release project',
  description: 'Deliver accessible work',
  archivedAt: null as string | null,
  version: 1,
  createdAt: stamp,
  updatedAt: stamp,
};
const task = {
  id: taskId,
  organizationId: org,
  teamId: team,
  projectId,
  number: 7,
  title: 'Prepare release',
  description: 'Check the workflow',
  status: 'TODO',
  priority: 'MEDIUM',
  dueDate: null as string | null,
  assigneeUserId: null as string | null,
  createdByUserId: user,
  version: 1,
  createdAt: stamp,
  updatedAt: stamp,
};
const comment = {
  id: commentId,
  taskId,
  authorUserId: user,
  authorName: 'Synthetic Owner',
  body: 'Ready for review' as string | null,
  deletedAt: null as string | null,
  editedAt: null as string | null,
  version: 1,
  createdAt: stamp,
  updatedAt: stamp,
};
async function identity(context: BrowserContext, role = 'OWNER') {
  await context.route('**/api/v1/me', (r) =>
    r.fulfill({
      json: {
        id: user,
        email: 'owner@example.test',
        displayName: 'Synthetic Owner',
        publicSessionId: 'a2222222-2222-4222-8222-222222222222',
      },
    }),
  );
  await context.route('**/api/v1/auth/csrf', (r) =>
    r.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await context.route('**/api/v1/me/organizations', (r) =>
    r.fulfill({ json: { items: [{ ...organization, role }] } }),
  );
  await context.route(`**/api/v1/organizations/${org}`, (r) =>
    r.fulfill({ json: { ...organization, role } }),
  );
}
async function work(context: BrowserContext, role = 'OWNER') {
  await identity(context, role);
  await context.route(`**/api/v1/organizations/${org}/teams`, (r) =>
    r.fulfill({ json: { items: [{ id: team, name: 'Delivery', archivedAt: null, version: 1 }] } }),
  );
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}`, (r) =>
    r.fulfill({ json: project }),
  );
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}/assignees`, (r) =>
    r.fulfill({ json: { items: [{ userId: user, displayName: 'Synthetic Owner' }] } }),
  );
  await context.route(`**/api/v1/organizations/${org}/projects*`, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/projects'))
      return r.fulfill({ json: { items: [project], nextCursor: null } });
    return r.fallback();
  });
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}/tasks*`, (r) =>
    r.fulfill({ json: { items: [task], nextCursor: null } }),
  );
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}`, (r) =>
    r.fulfill({ json: task }),
  );
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}/comments*`, (r) =>
    r.fulfill({ json: { items: [comment], nextCursor: null } }),
  );
}

test('authenticated projects entry renders its heading and creation form', async ({
  page,
  context,
}) => {
  await work(context);
  await page.goto(`/organizations/${org}/projects`);
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.getByLabel('Project title', { exact: true })).toBeVisible();
});

test('project creation carries the BFF mutation contract and navigates to the returned project', async ({
  page,
  context,
}) => {
  await work(context);
  let created = false;
  await context.route(`**/api/v1/organizations/${org}/projects`, async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
    expect(route.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
    expect(route.request().postDataJSON()).toEqual({
      title: 'Release project',
      description: 'Deliver accessible work',
      teamId: team,
    });
    created = true;
    await route.fulfill({ status: 201, json: project });
  });
  await page.goto(`/organizations/${org}/projects`);
  await page.getByLabel('Project title', { exact: true }).fill('Release project');
  await page.getByLabel('Project description', { exact: true }).fill('Deliver accessible work');
  await page.getByLabel('Project team', { exact: true }).selectOption(team);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page).toHaveURL(`/organizations/${org}/projects/${projectId}`);
  expect(created).toBe(true);
  await expect(page.getByRole('heading', { name: project.title, exact: true })).toBeVisible();
});

test('project filters and keyset pages retain literal search and reset pagination when filters change', async ({
  page,
  context,
}) => {
  await work(context);
  const queries: URLSearchParams[] = [];
  await context.route(`**/api/v1/organizations/${org}/projects?*`, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    queries.push(query);
    await route.fulfill({
      json: {
        items: [
          { ...project, title: query.has('cursor') ? 'Second matching project' : project.title },
        ],
        nextCursor: query.has('cursor') ? null : 'signed-ui-next',
      },
    });
  });
  await page.goto(`/organizations/${org}/projects`);
  await page.getByLabel('Search projects', { exact: true }).fill('literal%_');
  await page.getByLabel('Filter by team', { exact: true }).selectOption(team);
  await page.getByLabel('Project archive state', { exact: true }).selectOption('all');
  await page.getByRole('button', { name: 'Apply project filters', exact: true }).click();
  await expect.poll(() => queries.at(-1)?.get('q')).toBe('literal%_');
  expect(queries.at(-1)?.get('teamId')).toBe(team);
  expect(queries.at(-1)?.get('archived')).toBe('all');
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(page.getByText('Second matching project', { exact: true })).toBeVisible();
  expect(queries.at(-1)?.get('cursor')).toBe('signed-ui-next');
  expect(queries.at(-1)?.get('q')).toBe('literal%_');
  await page.getByLabel('Search projects', { exact: true }).fill('new search');
  await page.getByRole('button', { name: 'Apply project filters', exact: true }).click();
  await expect.poll(() => queries.at(-1)?.get('q')).toBe('new search');
  expect(queries.at(-1)?.has('cursor')).toBe(false);
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();
});

test('project quota conflicts stay visible and manual retry preserves the same creation intention', async ({
  page,
  context,
}) => {
  await work(context);
  const keys: string[] = [];
  await context.route(`**/api/v1/organizations/${org}/projects`, async (route) => {
    keys.push(route.request().headers()['idempotency-key']!);
    await route.fulfill({ status: 409, json: { code: 'PROJECT_QUOTA' } });
  });
  await page.goto(`/organizations/${org}/projects`);
  await page.getByLabel('Project title', { exact: true }).fill('Over quota');
  await page.getByLabel('Project team', { exact: true }).selectOption(team);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'current plan limit' })).toBeVisible();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[1]).toBe(keys[0]);
  await expect(page).toHaveURL(`/organizations/${org}/projects`);
});

test('task creation sends explicit calendar date, status, priority and assignee', async ({
  page,
  context,
}) => {
  await work(context);
  let input: unknown;
  await context.route(
    `**/api/v1/organizations/${org}/projects/${projectId}/tasks`,
    async (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
      input = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: task });
    },
  );
  await page.goto(`/organizations/${org}/projects/${projectId}`);
  await page.getByLabel('Task title', { exact: true }).fill('Prepare release');
  await page.getByLabel('Task description', { exact: true }).fill('Check the workflow');
  await page.getByLabel('Task status', { exact: true }).selectOption('IN_PROGRESS');
  await page.getByLabel('Task priority', { exact: true }).selectOption('HIGH');
  await page.getByLabel('Due date', { exact: true }).fill('2028-02-29');
  await page.getByLabel('Task assignee', { exact: true }).selectOption(user);
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(page).toHaveURL(`/organizations/${org}/tasks/${taskId}`);
  expect(input).toEqual({
    title: 'Prepare release',
    description: 'Check the workflow',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    dueDate: '2028-02-29',
    assigneeUserId: user,
  });
});

test('the Kanban status alternative is keyboard operated and uses the current resource version', async ({
  page,
  context,
}) => {
  await work(context);
  let current = { ...task };
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}/tasks?*`, (route) =>
    route.fulfill({ json: { items: [current], nextCursor: null } }),
  );
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}`, async (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().headers()['if-match']).toBe('"1"');
    expect(route.request().postDataJSON()).toEqual({ status: 'DONE' });
    current = { ...current, status: 'DONE', version: 2 };
    await route.fulfill({ json: current });
  });
  await page.goto(`/organizations/${org}/projects/${projectId}`);
  await page.getByRole('button', { name: 'Kanban view', exact: true }).click();
  await page.getByRole('button', { name: `Move ${task.title} to Done`, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('region', { name: 'Done tasks', exact: true })
      .getByRole('link', { name: /Prepare release/ }),
  ).toBeVisible();
  expect(current.version).toBe(2);
});

test('stale task edits reload the latest version before retrying instead of overwriting it', async ({
  page,
  context,
}) => {
  await work(context);
  let current = { ...task };
  const versions: string[] = [];
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      versions.push(route.request().headers()['if-match']!);
      if (versions.length === 1) {
        current = { ...current, title: 'Updated elsewhere', version: 2 };
        await route.fulfill({ status: 412, json: { code: 'VERSION_STALE' } });
      } else {
        current = { ...current, title: 'My fresh change', version: 3 };
        await route.fulfill({ json: current });
      }
    } else await route.fulfill({ json: current });
  });
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await page.getByLabel('Task title', { exact: true }).fill('My stale change');
  await page.getByRole('button', { name: 'Save task', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This item changed.' })).toBeVisible();
  await page.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await expect(page.getByLabel('Task title', { exact: true })).toHaveValue('Updated elsewhere');
  await page.getByLabel('Task title', { exact: true }).fill('My fresh change');
  await page.getByRole('button', { name: 'Save task', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My fresh change', exact: true })).toBeVisible();
  expect(versions).toEqual(['"1"', '"2"']);
});

test('comment create, edit and delete wait for server state and show only a redacted tombstone', async ({
  page,
  context,
}) => {
  await work(context);
  let current = { ...comment };
  let posted = false;
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}/comments*`, async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
      expect(route.request().postDataJSON()).toEqual({ body: 'Ready for review' });
      posted = true;
      await route.fulfill({ status: 201, json: current });
    } else await route.fulfill({ json: { items: posted ? [current] : [], nextCursor: null } });
  });
  await context.route(`**/api/v1/organizations/${org}/comments/${commentId}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      expect(route.request().headers()['if-match']).toBe('"1"');
      expect(route.request().postDataJSON()).toEqual({ body: 'Revised review text' });
      current = { ...current, body: 'Revised review text', editedAt: stamp, version: 2 };
    } else {
      expect(route.request().method()).toBe('DELETE');
      expect(route.request().headers()['if-match']).toBe('"2"');
      current = { ...current, body: null, deletedAt: stamp, version: 3 };
    }
    await route.fulfill({ json: current });
  });
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await page.getByLabel('Comment', { exact: true }).fill('Ready for review');
  await page.getByRole('button', { name: 'Post comment', exact: true }).click();
  await expect(page.getByText('Ready for review', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit comment by Synthetic Owner', exact: true }).click();
  await page.getByLabel('Edit comment', { exact: true }).fill('Revised review text');
  await page.getByRole('button', { name: 'Save comment', exact: true }).click();
  await expect(page.getByText('Revised review text', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: 'Delete comment by Synthetic Owner', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Delete this comment?' });
  await dialog
    .getByRole('button', { name: 'Delete comment by Synthetic Owner', exact: true })
    .click();
  await expect(page.getByText('Comment removed.', { exact: true })).toBeVisible();
  await expect(page.getByText('Revised review text', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Ready for review', { exact: true })).toHaveCount(0);
});

test('viewer and unavailable task states expose neither write controls nor inaccessible work', async ({
  page,
  context,
}) => {
  await work(context, 'VIEWER');
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await expect(page.getByRole('heading', { name: task.title, exact: true })).toBeVisible();
  await expect(page.getByLabel('Task title', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Post comment', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Edit comment by Synthetic Owner', exact: true }),
  ).toHaveCount(0);
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}`, (route) =>
    route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
  );
  await page.reload();
  await expect(
    page.getByRole('alert').filter({ hasText: 'not available to your account' }),
  ).toBeVisible();
  await expect(page.getByText(task.title, { exact: true })).toHaveCount(0);
});

test('project archival requires confirmation and leaves task content read-only', async ({
  page,
  context,
}) => {
  await work(context);
  let current = { ...project };
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}`, (route) =>
    route.fulfill({ json: current }),
  );
  await context.route(
    `**/api/v1/organizations/${org}/projects/${projectId}/archive`,
    async (route) => {
      expect(route.request().headers()['if-match']).toBe('"1"');
      current = { ...current, archivedAt: stamp, version: 2 };
      await route.fulfill({ json: current });
    },
  );
  await page.goto(`/organizations/${org}/projects/${projectId}`);
  await page.getByRole('button', { name: 'Archive project', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Archive this project?' })
    .getByRole('button', { name: 'Archive project', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Restore project', exact: true })).toBeVisible();
  await expect(
    page.getByText('This project is archived. Its tasks and comments are read-only.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create task', exact: true })).toHaveCount(0);
});

test('work screens render escaped text and remain keyboard accessible on mobile', async ({
  page,
  context,
}) => {
  await work(context);
  await context.route(`**/api/v1/organizations/${org}/projects/${projectId}`, (route) =>
    route.fulfill({ json: { ...project, description: '<img alt="synthetic mark"> plain text' } }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/organizations/${org}/projects/${projectId}`);
  await expect(
    page.getByText('<img alt="synthetic mark"> plain text', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Kanban view', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: `Move ${task.title} to Done`, exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
      ['serious', 'critical'].includes(v.impact ?? ''),
    ),
  ).toEqual([]);
  await page.screenshot({ path: '.local/m4-work-mobile.png', fullPage: true });
});

test('a server-valid 5001-emoji comment can be edited without losing its Unicode text', async ({
  page,
  context,
}) => {
  await work(context);
  const body = '💡'.repeat(5001);
  let current = { ...comment, body };
  let saved = false;
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}/comments*`, (route) =>
    route.fulfill({ json: { items: [current], nextCursor: null } }),
  );
  await context.route(`**/api/v1/organizations/${org}/comments/${commentId}`, async (route) => {
    expect(route.request().headers()['if-match']).toBe('"1"');
    expect(route.request().postDataJSON().body === body).toBe(true);
    saved = true;
    current = { ...current, version: 2 };
    await route.fulfill({ json: current });
  });
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await page.getByRole('button', { name: 'Edit comment by Synthetic Owner', exact: true }).click();
  await page.getByRole('button', { name: 'Save comment', exact: true }).click();
  await expect
    .poll(() => saved, { message: 'A valid Unicode comment must reach the API unchanged' })
    .toBe(true);
  await expect(page.getByLabel('Edit comment', { exact: true })).toHaveCount(0);
});

test('comment forms reject more than 10000 codepoints before sending a mutation', async ({
  page,
  context,
}) => {
  await work(context);
  let calls = 0;
  await context.route(`**/api/v1/organizations/${org}/comments/${commentId}`, async (route) => {
    calls++;
    await route.fulfill({ json: comment });
  });
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}/comments`, async (route) => {
    calls++;
    await route.fulfill({ json: comment });
  });
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await page.getByRole('button', { name: 'Edit comment by Synthetic Owner', exact: true }).click();
  await page.getByLabel('Edit comment', { exact: true }).fill('a'.repeat(10001));
  await page.getByRole('button', { name: 'Save comment', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Enter a comment of 1–10000 characters.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel edit', exact: true }).click();
  await page.getByLabel('Comment', { exact: true }).fill('a'.repeat(10001));
  await page.getByRole('button', { name: 'Post comment', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Enter a comment of 1–10000 characters.' }),
  ).toBeVisible();
  expect(calls).toBe(0);
});

test('new comments preserve exactly 10000 Unicode codepoints within the server limit', async ({
  page,
  context,
}) => {
  await work(context);
  const body = '💡'.repeat(10000);
  let posted = false;
  await context.route(`**/api/v1/organizations/${org}/tasks/${taskId}/comments`, async (route) => {
    expect(route.request().postDataJSON().body === body).toBe(true);
    posted = true;
    await route.fulfill({ status: 201, json: { ...comment, body } });
  });
  await page.goto(`/organizations/${org}/tasks/${taskId}`);
  await page.getByLabel('Comment', { exact: true }).fill(body);
  await page.getByRole('button', { name: 'Post comment', exact: true }).click();
  await expect.poll(() => posted).toBe(true);
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('');
});

test('project title limits count Unicode codepoints instead of UTF16 units', async ({
  page,
  context,
}) => {
  await work(context);
  let created = false;
  const validTitle = '💡'.repeat(160);
  await context.route(`**/api/v1/organizations/${org}/projects`, async (route) => {
    expect(route.request().postDataJSON().title === validTitle).toBe(true);
    created = true;
    await route.fulfill({ status: 201, json: project });
  });
  await page.goto(`/organizations/${org}/projects`);
  await page.getByLabel('Project title', { exact: true }).fill('a'.repeat(161));
  await page.getByLabel('Project team', { exact: true }).selectOption(team);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Use 160 characters or fewer.' }),
  ).toBeVisible();
  expect(created).toBe(false);
  await page.getByLabel('Project title', { exact: true }).fill(validTitle);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page).toHaveURL(`/organizations/${org}/projects/${projectId}`);
  expect(created).toBe(true);
});

test('organization task filters retain authorized project and assignee scope across keyset pages', async ({
  page,
  context,
}) => {
  await work(context);
  const queries: URLSearchParams[] = [];
  await context.route(`**/api/v1/organizations/${org}/tasks?*`, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    queries.push(query);
    await route.fulfill({
      json: {
        items: [{ ...task, title: query.has('cursor') ? 'Next scoped task' : task.title }],
        nextCursor: query.has('cursor') ? null : 'signed-task-next',
      },
    });
  });
  await page.goto(`/organizations/${org}/tasks`);
  await page.getByLabel('Filter task project', { exact: true }).selectOption(projectId);
  await page.getByLabel('Search tasks', { exact: true }).fill('release');
  await page.getByLabel('Filter by status', { exact: true }).selectOption('TODO');
  await page.getByLabel('Filter by priority', { exact: true }).selectOption('HIGH');
  await page.getByLabel('Filter by assignee', { exact: true }).selectOption(user);
  await page.getByLabel('Filter task team', { exact: true }).selectOption(team);
  await page.getByLabel('Due on or after', { exact: true }).fill('2026-12-01');
  await page.getByLabel('Due on or before', { exact: true }).fill('2026-12-31');
  await page.getByLabel('Tasks per page', { exact: true }).selectOption('5');
  await page.getByRole('button', { name: 'Apply task filters', exact: true }).click();
  await expect.poll(() => queries.at(-1)?.get('projectId')).toBe(projectId);
  for (const [name, value] of Object.entries({
    q: 'release',
    status: 'TODO',
    priority: 'HIGH',
    assigneeUserId: user,
    teamId: team,
    dueFrom: '2026-12-01',
    dueTo: '2026-12-31',
    limit: '5',
  }))
    expect(queries.at(-1)?.get(name)).toBe(value);
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(page.getByRole('link', { name: /Next scoped task/ })).toBeVisible();
  expect(queries.at(-1)?.get('cursor')).toBe('signed-task-next');
  expect(queries.at(-1)?.get('projectId')).toBe(projectId);
});

test('browsing project choices does not submit task filters before explicit Apply', async ({
  page,
  context,
}) => {
  await work(context);
  const taskQueries: URLSearchParams[] = [];
  const anotherProject = {
    ...project,
    id: 'd2222222-2222-4222-8222-222222222222',
    title: 'Another permitted project',
  };
  await context.route(`**/api/v1/organizations/${org}/tasks?*`, async (route) => {
    taskQueries.push(new URL(route.request().url()).searchParams);
    await route.fulfill({ json: { items: [task], nextCursor: null } });
  });
  await context.route(`**/api/v1/organizations/${org}/projects?*`, async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    await route.fulfill({
      json: {
        items: [cursor ? anotherProject : project],
        nextCursor: cursor ? null : 'project-choice-next',
      },
    });
  });
  await page.goto(`/organizations/${org}/tasks`);
  await expect(page.getByRole('link', { name: /Prepare release/ })).toBeVisible();
  const initialRequests = taskQueries.length;
  const form = page.locator('form.work-task-filters');
  await form.evaluate((element) => {
    const form = element as HTMLFormElement;
    form.dataset.submissions = '0';
    form.addEventListener('submit', () => {
      form.dataset.submissions = String(Number(form.dataset.submissions) + 1);
    });
  });
  await page.getByLabel('Search tasks', { exact: true }).fill('unsubmitted filter draft');
  await page.getByRole('button', { name: 'More project choices', exact: true }).click();
  await expect(
    page
      .getByRole('navigation', { name: 'Project filter pages', exact: true })
      .getByText('Page 2', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByLabel('Filter task project', { exact: true })
      .locator(`option[value="${anotherProject.id}"]`),
  ).toHaveText(anotherProject.title);
  await page.getByLabel('Filter task project', { exact: true }).selectOption(anotherProject.id);
  await page.getByRole('button', { name: 'Previous project choices', exact: true }).click();
  await expect(
    page
      .getByRole('navigation', { name: 'Project filter pages', exact: true })
      .getByText('Page 1', { exact: true }),
  ).toBeVisible();
  await expect(form).toHaveAttribute('data-submissions', '0');
  expect(taskQueries.length).toBe(initialRequests);
  await page.getByRole('button', { name: 'Apply task filters', exact: true }).click();
  await expect.poll(() => taskQueries.at(-1)?.get('q')).toBe('unsubmitted filter draft');
  await expect(form).toHaveAttribute('data-submissions', '1');
  expect(taskQueries.length).toBe(initialRequests + 1);
  expect(taskQueries.at(-1)?.get('projectId')).toBe(anotherProject.id);
});
