import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('sign-in entry renders an accessible form through the HTTPS application', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
    'href',
    '/register',
  );
});

test('registration validates input before sending a mutation', async ({ page }) => {
  let submitted = false;
  await page.route('**/api/v1/auth/register', async (route) => {
    submitted = true;
    await route.fulfill({ status: 202, json: { accepted: true } });
  });
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Display name').fill('Synthetic Person');
  await page.getByLabel('Email', { exact: true }).fill('person@example.test');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText('Use at least 15 characters.')).toBeVisible();
  expect(submitted).toBe(false);
});

test('verification captures and removes the fragment without consuming the token on GET', async ({
  page,
}) => {
  let submissions = 0;
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await page.route('**/api/v1/auth/verify-email', async (route) => {
    submissions++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
    expect(route.request().postDataJSON()).toEqual({
      token: 'synthetic-verification-token-for-ui-tests',
    });
    await route.fulfill({ json: { verified: true } });
  });
  await page.goto('/verify-email#token=synthetic-verification-token-for-ui-tests');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await expect(page).toHaveURL('/verify-email');
  expect(submissions).toBe(0);
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Email verified');
  expect(submissions).toBe(1);
});

test('recovery uses generic confirmation and the BFF CSRF contract', async ({ page }) => {
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await page.route('**/api/v1/auth/forgot-password', async (route) => {
    expect(route.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
    expect(route.request().postDataJSON()).toEqual({ email: 'unknown@example.test' });
    await route.fulfill({ status: 202, json: { accepted: true } });
  });
  await page.goto('/forgot-password');
  await page.getByLabel('Email', { exact: true }).fill('unknown@example.test');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists');
});

test('reset does not submit without an email-link token', async ({ page }) => {
  let submitted = false;
  await page.route('**/api/v1/auth/reset-password', async (route) => {
    submitted = true;
    await route.fulfill({ json: { reset: true } });
  });
  await page.goto('/reset-password');
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update password' })).toBeDisabled();
  await expect(page.getByRole('status')).toContainText('Open the reset link');
  expect(submitted).toBe(false);
});

test('account stays private when the API has no verified session', async ({ page }) => {
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      status: 401,
      json: { status: 401, code: 'SESSION_REQUIRED', title: 'Sign in required' },
    }),
  );
  await page.goto('/account');
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
});

test('principal changes clear account state in the original and another open tab', async ({
  page,
  context,
}) => {
  const alice = {
    id: 'a1111111-1111-4111-8111-111111111111',
    email: 'alice@example.test',
    displayName: 'Alice Synthetic',
    publicSessionId: 'a2222222-2222-4222-8222-222222222222',
  };
  const bob = {
    id: 'b1111111-1111-4111-8111-111111111111',
    email: 'bob@example.test',
    displayName: 'Bob Synthetic',
    publicSessionId: 'b2222222-2222-4222-8222-222222222222',
  };
  let principal: typeof alice | null = alice;
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      status: principal ? 200 : 401,
      json: principal ?? { code: 'SESSION_REQUIRED' },
    }),
  );
  await context.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await context.route('**/api/v1/auth/sessions', (route) => route.fulfill({ json: { items: [] } }));
  await context.route('**/api/v1/auth/logout', async (route) => {
    principal = null;
    await route.fulfill({ json: { signedOut: true } });
  });
  await context.route('**/api/v1/auth/login', async (route) => {
    principal = bob;
    await route.fulfill({ json: { user: bob, publicSessionId: bob.publicSessionId } });
  });
  await page.goto('/account');
  await expect(page.getByText('Alice Synthetic', { exact: true })).toBeVisible();
  const other = await context.newPage();
  let releaseHydration: (() => void) | undefined;
  let hydrationBlocked: (() => void) | undefined;
  const heldHydration = new Promise<void>((resolve) => {
    releaseHydration = resolve;
  });
  const blockedHydration = new Promise<void>((resolve) => {
    hydrationBlocked = resolve;
  });
  await other.route('**/_next/static/chunks/**', async (route) => {
    if (new URL(other.url()).pathname === '/login') {
      hydrationBlocked?.();
      await heldHydration;
    }
    await route.continue().catch(() => undefined);
  });
  await other.goto('/account');
  await expect(other.getByText('Alice Synthetic', { exact: true })).toBeVisible();
  await page.bringToFront();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await expect(other).toHaveURL('/login');
  await blockedHydration;
  await page.getByLabel('Email', { exact: true }).fill('bob@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic password for Bob');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Bob Synthetic', { exact: true })).toBeVisible();
  releaseHydration?.();
  await expect(other.getByText('Bob Synthetic', { exact: true })).toBeVisible();
  await expect(page.getByText('Alice Synthetic', { exact: true })).toHaveCount(0);
  await expect(other.getByText('Alice Synthetic', { exact: true })).toHaveCount(0);
  await page.goto('/');
  await page.goBack();
  await expect(page.getByText('Bob Synthetic', { exact: true })).toBeVisible();
  await expect(page.getByText('Alice Synthetic', { exact: true })).toHaveCount(0);
});

test('foreground revalidation rejects a delayed previous-principal session response', async ({
  page,
  context,
}) => {
  const alice = {
    id: 'a1111111-1111-4111-8111-111111111111',
    email: 'alice@example.test',
    displayName: 'Alice Synthetic',
    publicSessionId: 'a2222222-2222-4222-8222-222222222222',
  };
  const bob = {
    id: 'b1111111-1111-4111-8111-111111111111',
    email: 'bob@example.test',
    displayName: 'Bob Synthetic',
    publicSessionId: 'b2222222-2222-4222-8222-222222222222',
  };
  let principal = alice;
  let release: (() => void) | undefined;
  let started: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  await context.route('**/api/v1/me', (route) => route.fulfill({ json: principal }));
  await context.route('**/api/v1/auth/sessions', async (route) => {
    requests++;
    if (requests === 1) {
      started?.();
      await delayed;
      await route
        .fulfill({
          json: {
            items: [
              {
                id: 'a3333333-3333-4333-8333-333333333333',
                createdAt: '2025-01-01T10:00:00Z',
                lastSeenAt: '2025-01-01T10:00:00Z',
                current: true,
              },
            ],
          },
        })
        .catch(() => undefined);
    } else await route.fulfill({ json: { items: [] } });
  });
  await page.goto('/account');
  await expect(page.getByText('Alice Synthetic', { exact: true })).toBeVisible();
  await waiting;
  principal = bob;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Bob Synthetic', { exact: true })).toBeVisible();
  release?.();
  await expect(page.getByText('No active sessions found.')).toBeVisible();
  await expect(page.getByText('Alice Synthetic', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/01\/01\/2025/)).toHaveCount(0);
});

test('public auth forms are keyboard accessible and have no serious automated accessibility findings', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeFocused();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
  await page.screenshot({ path: '.local/m2-login.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
  await page.screenshot({ path: '.local/m2-register-mobile.png', fullPage: true });
});
