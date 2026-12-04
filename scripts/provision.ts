import 'dotenv/config';
import { Pool } from 'pg';

async function main() {
  const url = process.env.MIGRATOR_DATABASE_URL;
  if (!url || process.env.APP_MODE !== 'local' || new URL(url).pathname !== '/projet9_local') {
    throw new Error('Provisioning is restricted to the explicitly configured local demo database');
  }
  const pool = new Pool({ connectionString: url });
  try {
    for (const key of ['AUTH', 'TENANT', 'BILLING', 'QUEUE', 'WEBHOOK', 'SIMULATOR']) {
      const name = `p9_${key.toLowerCase()}`;
      const password = process.env[`${key}_DB_PASSWORD`];
      if (!password || !/^[a-f0-9]{64}$/.test(password))
        throw new Error(`Missing generated ${key} password`);
      const exists = await pool.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [name]);
      if (!exists.rowCount) {
        // Both role and password have closed, validated alphabets; PostgreSQL DDL
        // does not support parameter binding for CREATE ROLE's identifier/literal.
        await pool.query(
          `CREATE ROLE ${name} LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
        );
      }
    }
    for (const name of ['p9_policy', 'p9_bootstrap']) {
      const exists = await pool.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [name]);
      if (!exists.rowCount) await pool.query(`CREATE ROLE ${name} NOLOGIN BYPASSRLS NOINHERIT`);
    }
    console.log('Local runtime and NOLOGIN helper roles provisioned; no credentials printed.');
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error('Local role provisioning failed; check configuration and DB availability.');
  process.exitCode = 1;
});
