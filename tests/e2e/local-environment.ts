/** Fixtures are privileged: refuse any environment outside the two synthetic local profiles. */
export function browserFixtureEnvironment(env: NodeJS.ProcessEnv = process.env) {
  try {
    const db = new URL(env.MIGRATOR_DATABASE_URL ?? ''),
      mail = new URL(env.MAILPIT_URL ?? 'http://127.0.0.1:18025');
    const parameters = [...db.searchParams];
    const local = ['localhost', '127.0.0.1', '[::1]'];
    if (
      !['local', 'ci'].includes(env.APP_MODE ?? '') ||
      !['https://localhost:3443', 'https://localhost:3447'].includes(env.PUBLIC_ORIGIN ?? '') ||
      !['postgres:', 'postgresql:'].includes(db.protocol) ||
      !local.includes(db.hostname) ||
      db.username !== 'p9_migrator' ||
      !db.password ||
      db.pathname !== '/projet9_local' ||
      db.hash ||
      (parameters.length !== 0 &&
        (parameters.length !== 1 ||
          parameters[0]![0] !== 'schema' ||
          parameters[0]![1] !== 'public')) ||
      !['55439', '55449'].includes(db.port) ||
      mail.protocol !== 'http:' ||
      !local.includes(mail.hostname) ||
      !['18025', '18027'].includes(mail.port) ||
      mail.username ||
      mail.password ||
      mail.search ||
      mail.hash ||
      mail.pathname !== '/'
    )
      throw new Error();
    if (
      env.PUBLIC_ORIGIN!.endsWith(':3447') !== (db.port === '55449') ||
      (db.port === '55449') !== (mail.port === '18027')
    )
      throw new Error();
    return { databaseUrl: env.MIGRATOR_DATABASE_URL!, mailpitOrigin: mail.origin };
  } catch {
    throw new Error('ISOLATED_LOCAL_BROWSER_FIXTURES_REQUIRED');
  }
}
