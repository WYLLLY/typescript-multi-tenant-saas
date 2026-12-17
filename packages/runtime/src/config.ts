export type RuntimeEnvironment = Record<string, string | undefined>;
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const roles = ['AUTH', 'TENANT', 'BILLING', 'QUEUE', 'WEBHOOK', 'SIMULATOR', 'MIGRATOR'] as const;
type Role = (typeof roles)[number];
function invalid(): never {
  throw new Error('RUNTIME_CONFIG_INVALID');
}
function secret(env: RuntimeEnvironment, name: string) {
  if (!/^[A-Za-z0-9._~+/-]{32,256}$/.test(env[name] ?? '') || new Set(env[name]).size < 8)
    invalid();
  return env[name]!;
}
export function assertLocalTelemetry(env: RuntimeEnvironment = process.env) {
  // This release has manual local spans only, no ambient exporter/resource setup.
  if (Object.entries(env).some(([key, value]) => key.startsWith('OTEL_') && Boolean(value)))
    invalid();
}
function base(env: RuntimeEnvironment) {
  if (
    !['local', 'ci', 'test'].includes(env.APP_MODE ?? '') ||
    (env.RUNTIME_NETWORK !== undefined && !['host', 'container'].includes(env.RUNTIME_NETWORK))
  )
    invalid();
  assertLocalTelemetry(env);
  for (const key of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']) if (env[key]) invalid();
  try {
    const origin = new URL(env.PUBLIC_ORIGIN ?? '');
    if (
      origin.protocol !== 'https:' ||
      origin.origin !== env.PUBLIC_ORIGIN ||
      !localHosts.has(origin.hostname) ||
      origin.username ||
      origin.password
    )
      invalid();
  } catch {
    invalid();
  }
  return env.RUNTIME_NETWORK === 'container';
}
export function assertRoleDatabase(env: RuntimeEnvironment, role: Role) {
  try {
    const url = new URL(env[`${role}_DATABASE_URL`] ?? '');
    const params = [...url.searchParams];
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !(
        localHosts.has(url.hostname) ||
        (env.RUNTIME_NETWORK === 'container' && url.hostname === 'db')
      ) ||
      decodeURIComponent(url.username) !== `p9_${role.toLowerCase()}` ||
      !url.password ||
      (env.RUNTIME_NETWORK === 'container'
        ? url.hostname !== 'db' || url.port !== '5432'
        : !['55439', '55449'].includes(url.port) &&
          !(
            url.port === '55619' &&
            env.APP_MODE === 'test' &&
            env.AUDIT_DATABASE_PROFILE === 'isolated'
          )) ||
      !/^\/projet9_(?:local|m7_[a-z0-9_]+)$/.test(url.pathname) ||
      url.hash ||
      (params.length !== 0 &&
        (params.length !== 1 || params[0]![0] !== 'schema' || params[0]![1] !== 'public'))
    )
      invalid();
  } catch {
    invalid();
  }
}
function narrow(env: RuntimeEnvironment, allowed: readonly Role[]) {
  // Test fixtures also provision/check privileged roles in their own process.
  // Serving production processes are always restricted to their actual inputs.
  if (env.NODE_ENV === 'production') {
    if (env.PG_ADMIN_PASSWORD || roles.some((role) => env[`${role}_DB_PASSWORD`])) invalid();
    for (const role of roles) if (!allowed.includes(role) && env[`${role}_DATABASE_URL`]) invalid();
  }
}
function encryption(env: RuntimeEnvironment) {
  if (
    !/^[a-f0-9]{64}$/i.test(env.TOKEN_ENCRYPTION_KEY ?? '') ||
    new Set(Buffer.from(env.TOKEN_ENCRYPTION_KEY ?? '', 'hex')).size < 8
  )
    invalid();
}
export function apiRuntime(env: RuntimeEnvironment = process.env) {
  const container = base(env);
  if (env.BILLING_MODE !== 'simulation') invalid();
  const required = ['AUTH', 'TENANT', 'WEBHOOK', 'SIMULATOR'] as const;
  required.forEach((role) => assertRoleDatabase(env, role));
  narrow(env, required);
  const values = [
    secret(env, 'BFF_TOKEN'),
    secret(env, 'CURSOR_SECRET'),
    secret(env, 'SIMULATION_WEBHOOK_SECRET'),
  ];
  encryption(env);
  values.push(env.TOKEN_ENCRYPTION_KEY!);
  if (new Set(values).size !== values.length) invalid();
  const port = Number(env.PORT ?? 4100);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) invalid();
  return { host: container ? '0.0.0.0' : '127.0.0.1', port };
}
export function workerRuntime(env: RuntimeEnvironment = process.env) {
  const container = base(env);
  if (env.BILLING_MODE !== 'simulation') invalid();
  const required = ['QUEUE', 'BILLING', 'SIMULATOR'] as const;
  required.forEach((role) => assertRoleDatabase(env, role));
  narrow(env, required);
  encryption(env);
  const host = env.SMTP_HOST ?? '127.0.0.1',
    port = Number(env.SMTP_PORT ?? 11025);
  if (
    !(localHosts.has(host) || (container && host === 'mail')) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535
  )
    invalid();
  return { smtpHost: host, smtpPort: port };
}
export function webRuntime(env: RuntimeEnvironment = process.env) {
  const container = base(env);
  secret(env, 'BFF_TOKEN');
  if (
    roles.some((role) => Boolean(env[`${role}_DATABASE_URL`] || env[`${role}_DB_PASSWORD`])) ||
    env.PG_ADMIN_PASSWORD ||
    env.TOKEN_ENCRYPTION_KEY ||
    env.CURSOR_SECRET ||
    env.SIMULATION_WEBHOOK_SECRET
  )
    invalid();
  try {
    const url = new URL(env.API_INTERNAL_URL ?? '');
    if (
      url.protocol !== 'http:' ||
      url.port !== '4100' ||
      !(localHosts.has(url.hostname) || (container && url.hostname === 'api')) ||
      url.pathname !== '/' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      invalid();
  } catch {
    invalid();
  }
  return {
    apiOrigin: env.API_INTERNAL_URL!,
    publicOrigin: env.PUBLIC_ORIGIN!,
    internalToken: env.BFF_TOKEN!,
  };
}
