export interface LocalDatabase {
  url: string;
  database: string;
  container: 'projet9-db-1' | 'projet9-m7-db-1';
  port: number;
  dockerContext: 'colima-apiqa' | 'default';
}
export const TARGET = /^projet9_m7_(upgrade|restore)_[a-f0-9]{24}$/;
export function localDatabase(
  value: string,
  dockerContext: 'colima-apiqa' | 'default' = 'colima-apiqa',
): LocalDatabase {
  try {
    const url = new URL(value),
      parameters = [...url.searchParams];
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !['55439', '55449'].includes(url.port) ||
      url.username !== 'p9_migrator' ||
      url.hash ||
      (parameters.length !== 0 &&
        (parameters.length !== 1 ||
          parameters[0]![0] !== 'schema' ||
          parameters[0]![1] !== 'public')) ||
      !(url.pathname === '/projet9_local' || TARGET.test(url.pathname.slice(1)))
    )
      throw new Error();
    return {
      url: value,
      database: url.pathname.slice(1),
      container: url.port === '55439' ? 'projet9-db-1' : 'projet9-m7-db-1',
      port: Number(url.port),
      dockerContext,
    };
  } catch {
    throw new Error('LOCAL_DATABASE_REQUIRED');
  }
}
export function operationConfig(env: NodeJS.ProcessEnv = process.env) {
  if (
    !['local', 'ci', 'test'].includes(env.APP_MODE ?? '') ||
    env.BILLING_MODE !== 'simulation' ||
    env.STRIPE_SECRET_KEY ||
    env.STRIPE_WEBHOOK_SECRET
  )
    throw new Error('LOCAL_SIMULATION_REQUIRED');
  const context = env.OPERATIONS_DOCKER_CONTEXT ?? 'colima-apiqa';
  if (
    !['colima-apiqa', 'default'].includes(context) ||
    (context === 'default' && env.APP_MODE !== 'ci')
  )
    throw new Error('LOCAL_DOCKER_CONTEXT_REQUIRED');
  return localDatabase(env.MIGRATOR_DATABASE_URL ?? '', context as 'colima-apiqa' | 'default');
}
export function databaseUrl(config: LocalDatabase, database: string) {
  if (database !== 'projet9_local' && !TARGET.test(database))
    throw new Error('LOCAL_DATABASE_REQUIRED');
  const url = new URL(config.url);
  url.pathname = `/${database}`;
  return url.toString();
}
