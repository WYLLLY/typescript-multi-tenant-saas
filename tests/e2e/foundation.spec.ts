import { test, expect } from '@playwright/test';

test('browser enters the actual HTTPS Caddy -> Next BFF -> private Nest flow', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'A clear place for your team’s work.' }),
  ).toBeVisible();
  await page.screenshot({ path: '.local/m1-foundation.png', fullPage: true });
  const ready = await page.request.get('/api/v1/health/ready');
  expect(ready.status()).toBe(200);
  expect(await ready.json()).toEqual({ status: 'ready' });
  expect(ready.headers()['cache-control']).toContain('no-store');
  await page.getByRole('link', { name: 'Check the BFF → API connection' }).click();
  await expect(page.locator('body')).toContainText('"status":"ok"');
});

test('public entry refuses unknown paths, methods, forged origins and oversized JSON', async ({
  request,
  baseURL,
}) => {
  expect((await request.get('/api/v1/unknown')).status()).toBe(404);
  expect((await request.put('/api/v1/me', { data: {} })).status()).toBe(405);
  expect(
    (
      await request.post('/api/v1/auth/login', {
        headers: { Origin: 'https://attacker.example.test', 'X-CSRF-Token': 'synthetic' },
        data: {},
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post('/api/v1/auth/login', {
        headers: { Origin: new URL(baseURL!).origin, 'X-CSRF-Token': 'synthetic' },
        data: { value: 'x'.repeat(70000) },
      })
    ).status(),
  ).toBe(413);
});

test('the private API cannot be used directly without BFF authentication', async ({ request }) => {
  const response = await request.get('http://127.0.0.1:4100/api/v1/health/live', {
    headers: { Cookie: '__Host-session=synthetic', 'X-BFF-Client-IP': '127.0.0.2' },
  });
  expect(response.status()).toBe(401);
  expect((await response.json()).code).toBe('BFF_REQUIRED');
});
