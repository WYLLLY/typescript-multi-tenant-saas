import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { readPrivate } from '../packages/operations/archive';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chromium, expect, type BrowserContext } from '@playwright/test';
import { browserFixtureEnvironment } from '../tests/e2e/local-environment';
import { demoReceipt, type DemoPlan } from '../packages/operations/src/demo';
function check(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}
async function main() {
  const profile = browserFixtureEnvironment();
  check(new URL(profile.databaseUrl).port === '55449', 'RESTART_REQUIRES_M7_PROFILE');
  const file = demoReceipt(process.cwd(), 55449);
  const plan = JSON.parse(readPrivate(file, 64 * 1024).toString('utf8')) as DemoPlan & {
    status: string;
  };
  check(
    plan.status === 'COMMITTED' &&
      plan.origin === process.env.PUBLIC_ORIGIN &&
      plan.organizations.length === 2,
    'RESTART_DEMO_NOT_COMMITTED',
  );
  const [a, b] = plan.organizations;
  check(a && b, 'RESTART_DEMO_MISSING');
  const browser = await chromium.launch();
  const contexts: BrowserContext[] = [];
  const identities: { id: string; publicSessionId: string }[] = [];
  try {
    for (const account of [a.accounts[0]!, a.accounts[2]!, a.accounts[3]!, b.accounts[0]!]) {
      const context = await browser.newContext({ baseURL: plan.origin, ignoreHTTPSErrors: true });
      contexts.push(context);
      const csrf = await context.request.get('/api/v1/auth/csrf');
      check(csrf.status() === 200, 'RESTART_CSRF_FAILED');
      const response = await context.request.post('/api/v1/auth/login', {
        data: { email: account.email, password: account.password },
        headers: { Origin: plan.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
      });
      check(response.status() === 200, 'RESTART_LOGIN_FAILED');
      const meResponse = await context.request.get('/api/v1/me');
      check(meResponse.status() === 200, 'RESTART_IDENTITY_FAILED');
      const me = await meResponse.json();
      check(
        me.id === account.id && typeof me.publicSessionId === 'string',
        'RESTART_IDENTITY_FAILED',
      );
      identities.push({ id: account.id, publicSessionId: me.publicSessionId });
    }
    const [owner, member, viewer, foreign] = contexts as [
      BrowserContext,
      BrowserContext,
      BrowserContext,
      BrowserContext,
    ];
    const taskPath = `/api/v1/organizations/${a.id}/tasks/${a.tasks[0]}`;
    const task = await owner.request.get(taskPath);
    check(task.status() === 200, 'RESTART_TASK_READ_FAILED');
    const version = (await task.json()).version as number;
    const description = `Synthetic restart acceptance ${randomUUID()}`;
    const csrf = await owner.request.get('/api/v1/auth/csrf');
    const patch = await owner.request.patch(taskPath, {
      data: { description },
      headers: {
        Origin: plan.origin,
        'X-CSRF-Token': (await csrf.json()).csrfToken,
        'Idempotency-Key': randomUUID(),
        'If-Match': `"${version}"`,
      },
    });
    check(patch.status() === 200, 'RESTART_TASK_WRITE_FAILED');
    async function verify() {
      for (const [index, context] of contexts.entries()) {
        const response = await context.request.get('/api/v1/me');
        check(response.status() === 200, 'RESTART_SESSION_NOT_PERSISTED');
        const me = await response.json();
        check(
          me.id === identities[index]!.id &&
            me.publicSessionId === identities[index]!.publicSessionId,
          'RESTART_SESSION_IDENTITY_CHANGED',
        );
      }
      const state = await owner.request.get(taskPath);
      check(
        state.status() === 200 && (await state.json()).description === description,
        'RESTART_WRITE_NOT_PERSISTED',
      );
      check(
        (
          await member.request.get(`/api/v1/organizations/${a!.id}/projects/${a!.projects[1]}`)
        ).status() === 404,
        'RESTART_TEAM_BOUNDARY_FAILED',
      );
      check(
        (await viewer.request.get(`/api/v1/organizations/${a!.id}/admin-dashboard`)).status() ===
          403,
        'RESTART_ROLE_BOUNDARY_FAILED',
      );
      check(
        (await owner.request.get(`/api/v1/organizations/${b!.id}/dashboard`)).status() === 404,
        'RESTART_TENANT_BOUNDARY_FAILED',
      );
      check(
        (await foreign.request.get(taskPath)).status() === 404,
        'RESTART_REVERSE_TENANT_BOUNDARY_FAILED',
      );
      for (const path of ['dashboard', 'admin-dashboard', 'audit-events', 'billing'])
        check(
          (await owner.request.get(`/api/v1/organizations/${a!.id}/${path}`)).status() === 200,
          'RESTART_INTERMODULE_READ_FAILED',
        );
      const comments = await owner.request.get(`${taskPath}/comments`);
      check(
        comments.status() === 200 &&
          (await comments.json()).items.some((item: { id: string }) => item.id === a!.comment),
        'RESTART_COMMENT_NOT_PERSISTED',
      );
      const page = await owner.newPage();
      await page.goto('/account');
      await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
      await page.close();
    }
    await verify();
    const result = spawnSync(process.execPath, ['scripts/container-restart.mjs'], {
      stdio: 'pipe',
      env: process.env,
      maxBuffer: 2 * 1024 * 1024,
      timeout: 240000,
    });
    check(result.status === 0, 'RESTART_LOCAL_CONTAINERS_FAILED');
    await expect
      .poll(
        async () => {
          try {
            return (await owner.request.get('/api/v1/health/ready', { timeout: 3000 })).status();
          } catch {
            return 0;
          }
        },
        { timeout: 30000, message: 'Local restarted HTTPS entry must become ready' },
      )
      .toBe(200);
    await verify();
    writeFileSync(
      '.local/m7/restart-acceptance.json',
      JSON.stringify({
        state: 'PASS',
        at: new Date().toISOString(),
        httpsChromium: true,
        persistedSessions: 4,
        persistedWrite: true,
        comments: true,
        intermodules: true,
        organizationIsolation: true,
        teamIsolation: true,
        roleIsolation: true,
        restarted: ['db', 'mail', 'api', 'web', 'worker', 'edge'],
      }) + '\n',
      { mode: 0o600 },
    );
    console.log(
      'PASS: local HTTPS Chromium sessions, persisted write/comments, intermodule reads and tenant/team/role separation before and after restart.',
    );
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await browser.close();
  }
}
void main().catch((error: unknown) => {
  const code =
    error instanceof Error && /^RESTART_[A-Z_]+$/.test(error.message)
      ? error.message
      : 'LOCAL_RESTART_ACCEPTANCE_FAILED';
  console.error(code);
  process.exitCode = 1;
});
