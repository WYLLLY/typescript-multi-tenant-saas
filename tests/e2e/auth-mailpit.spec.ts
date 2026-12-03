import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

interface MailSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}
async function emailToken(
  request: APIRequestContext,
  address: string,
  subject: string,
): Promise<string> {
  let id = '';
  await expect
    .poll(
      async () => {
        const res = await request.get('http://127.0.0.1:18025/api/v1/messages');
        const data = (await res.json()) as { messages: MailSummary[] };
        id =
          data.messages.find(
            (m) => m.Subject === subject && m.To.some((to) => to.Address === address),
          )?.ID ?? '';
        return Boolean(id);
      },
      {
        timeout: 20000,
        message: 'The local worker must deliver the synthetic verification/reset email to Mailpit',
      },
    )
    .toBe(true);
  const mail = (await (
    await request.get(`http://127.0.0.1:18025/api/v1/message/${id}`)
  ).json()) as { Text: string };
  const match = mail.Text.match(/#token=([\w-]{43})/);
  expect(Boolean(match), 'The local synthetic email must contain a usable one-time link').toBe(
    true,
  );
  return match![1]!;
}
async function openEmailLanding(page: Page, path: string, token: string) {
  await page.goto(path);
  // The fragment never reaches a server access log, and is immediately removed
  // by the real UI. Avoid printing a full token-bearing URL in test errors.
  await page.evaluate((value) => {
    location.hash = new URLSearchParams({ token: value }).toString();
  }, token);
  await expect(page).toHaveURL(path);
}
async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account');
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
}

test('real HTTPS signup -> Mailpit -> explicit verify -> sessions -> reset -> old-session denial', async ({
  page,
  context,
  browser,
  request,
  baseURL,
}) => {
  test.setTimeout(90000);
  const url = process.env.MIGRATOR_DATABASE_URL!;
  if (
    process.env.APP_MODE !== 'local' ||
    !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)
  )
    throw new Error('This fixture requires the isolated local demo database');
  const owner = new Pool({ connectionString: url });
  const email = `browser-${randomUUID()}@example.test`,
    password = `Initial-Synthetic-${randomUUID()}`,
    replacement = `Reset-Synthetic-${randomUUID()}`;
  const second = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    await page.goto('/register');
    await page.getByLabel('Display name').fill('Browser Synthetic');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('check your email');
    const verify = await emailToken(request, email, 'Verify your email');
    await openEmailLanding(page, '/verify-email', verify);
    expect(
      (await owner.query('SELECT verified_at FROM users WHERE email=$1', [email])).rows[0]
        .verified_at,
    ).toBeNull();
    await page.getByRole('button', { name: 'Verify email', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Email verified');
    await signIn(page, email, password);
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === '__Host-session');
    expect({
      httpOnly: cookie?.httpOnly,
      secure: cookie?.secure,
      sameSite: cookie?.sameSite,
      path: cookie?.path,
    }).toEqual({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    const otherPage = await second.newPage();
    await signIn(otherPage, email, password);
    const original = await second.request.get('/api/v1/me');
    expect(original.status()).toBe(200);
    await page.goto('/forgot-password');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('status')).toContainText('If an account exists');
    const reset = await emailToken(request, email, 'Reset your password');
    await openEmailLanding(page, '/reset-password', reset);
    await page.getByLabel('New password', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page).toHaveURL('/login');
    expect((await second.request.get('/api/v1/me')).status()).toBe(401);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL('/account');
    await expect(page.getByText('This browser', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out all sessions', exact: true }).click();
    await expect(page).toHaveURL('/login');
    expect((await context.request.get('/api/v1/me')).status()).toBe(401);
  } finally {
    await second.close();
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const ids = (await c.query('SELECT id FROM users WHERE email=$1', [email])).rows.map(
        (r) => r.id as string,
      );
      for (const table of ['sessions', 'one_time_tokens', 'security_events'])
        await c.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`, [ids]);
      await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [ids]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
      await owner.end();
    }
  }
});

test('Caddy overwrites caller network identity before authenticated BFF rate limiting', async ({
  playwright,
  baseURL,
}) => {
  const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  const ips = ['203.0.113.230', '203.0.113.231'];
  try {
    for (const ip of ips) {
      const client = await playwright.request.newContext({
        baseURL,
        ignoreHTTPSErrors: true,
        extraHTTPHeaders: {
          'X-Trusted-Client-IP': ip,
          'X-Forwarded-For': ip,
          'X-BFF-Client-IP': ip,
          'X-BFF-Token': 'untrusted-browser-value',
        },
      });
      try {
        const response = await client.get('/api/v1/auth/csrf');
        expect(response.status()).toBe(200);
        expect(response.headers()['set-cookie']?.includes('__Host-presession=')).toBe(true);
      } finally {
        await client.dispose();
      }
    }
    const keys = ips.map((ip) => `ip:csrf:${createHash('sha256').update(ip).digest('hex')}`);
    expect(
      (await owner.query('SELECT bucket FROM rate_limits WHERE bucket=ANY($1::text[])', [keys]))
        .rowCount,
    ).toBe(0);
  } finally {
    await owner.end();
  }
});
