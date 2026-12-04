import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';

let app: INestApplication;
const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
beforeAll(async () => {
  app = await createApi();
  await app.init();
});
afterAll(async () => {
  await app?.close();
  await owner.end();
});

describe('private Nest API foundation', () => {
  it.each([
    [
      'REVOKE EXECUTE ON FUNCTION public.billing_customer_org(text) FROM p9_queue',
      'GRANT EXECUTE ON FUNCTION public.billing_customer_org(text) TO p9_queue',
    ],
    [
      'ALTER TABLE billing_sim_customers DISABLE ROW LEVEL SECURITY',
      'ALTER TABLE billing_sim_customers ENABLE ROW LEVEL SECURITY',
    ],
    [
      'REVOKE SELECT ON billing_sim_subscriptions FROM p9_simulator',
      'GRANT SELECT ON billing_sim_subscriptions TO p9_simulator',
    ],
    ['GRANT SELECT ON projects TO p9_billing', 'REVOKE SELECT ON projects FROM p9_billing'],
  ])(
    'fails M5 readiness closed when a billing prerequisite changes: %s',
    async (remove, restore) => {
      await owner.query(remove);
      try {
        expect(
          (
            await request(app.getHttpServer())
              .get('/api/v1/health/ready')
              .set('X-BFF-Token', process.env.BFF_TOKEN!)
          ).status,
        ).toBe(503);
      } finally {
        await owner.query(restore);
      }
      expect(
        (
          await request(app.getHttpServer())
            .get('/api/v1/health/ready')
            .set('X-BFF-Token', process.env.BFF_TOKEN!)
        ).status,
      ).toBe(200);
    },
  );
  it.each([
    [
      'REVOKE EXECUTE ON FUNCTION public.context_org() FROM PUBLIC',
      'GRANT EXECUTE ON FUNCTION public.context_org() TO PUBLIC',
    ],
    [
      'REVOKE EXECUTE ON FUNCTION public.is_member(uuid) FROM p9_tenant',
      'GRANT EXECUTE ON FUNCTION public.is_member(uuid) TO p9_tenant',
    ],
    ['REVOKE SELECT ON memberships FROM p9_policy', 'GRANT SELECT ON memberships TO p9_policy'],
    ['ALTER ROLE p9_bootstrap LOGIN', 'ALTER ROLE p9_bootstrap NOLOGIN'],
    [
      'REVOKE EXECUTE ON FUNCTION public.organization_directory(uuid) FROM p9_tenant',
      'GRANT EXECUTE ON FUNCTION public.organization_directory(uuid) TO p9_tenant',
    ],
    [
      'REVOKE EXECUTE ON FUNCTION public.create_organization_once(text,text,text,text) FROM p9_tenant',
      'GRANT EXECUTE ON FUNCTION public.create_organization_once(text,text,text,text) TO p9_tenant',
    ],
    [
      'REVOKE EXECUTE ON FUNCTION public.accept_invitation(text) FROM p9_tenant',
      'GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO p9_tenant',
    ],
    [
      'REVOKE SELECT ON organization_creation_keys FROM p9_bootstrap',
      'GRANT SELECT ON organization_creation_keys TO p9_bootstrap',
    ],
  ])('fails readiness when a helper prerequisite changes: %s', async (remove, restore) => {
    await owner.query(remove);
    try {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .set('X-BFF-Token', process.env.BFF_TOKEN!);
      expect(res.status).toBe(503);
    } finally {
      await owner.query(restore);
    }
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/v1/health/ready')
          .set('X-BFF-Token', process.env.BFF_TOKEN!)
      ).status,
    ).toBe(200);
  });
  it('fails readiness if a required runtime membership grant disappears', async () => {
    await owner.query('REVOKE SELECT ON memberships FROM p9_tenant');
    try {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .set('X-BFF-Token', process.env.BFF_TOKEN!);
      expect(res.status).toBe(503);
    } finally {
      await owner.query('GRANT SELECT ON memberships TO p9_tenant');
    }
  });
  it('refuses direct API requests without BFF authentication even when cookies are supplied', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Cookie', '__Host-session=synthetic-cookie');
    expect(res.status).toBe(401);
  });
  it('accepts an authenticated BFF health request and never caches it', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('X-BFF-Token', process.env.BFF_TOKEN!);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toContain('no-store');
  });
  it('verifies runtime RLS/grants on readiness rather than only SELECT1', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .set('X-BFF-Token', process.env.BFF_TOKEN!);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
  });
  it('fails readiness closed if a tenant table loses RLS while liveness stays independent', async () => {
    await owner.query('ALTER TABLE projects DISABLE ROW LEVEL SECURITY');
    try {
      const ready = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .set('X-BFF-Token', process.env.BFF_TOKEN!);
      const live = await request(app.getHttpServer())
        .get('/api/v1/health/live')
        .set('X-BFF-Token', process.env.BFF_TOKEN!);
      expect(ready.status).toBe(503);
      expect(live.status).toBe(200);
    } finally {
      await owner.query('ALTER TABLE projects ENABLE ROW LEVEL SECURITY');
    }
  });
});
