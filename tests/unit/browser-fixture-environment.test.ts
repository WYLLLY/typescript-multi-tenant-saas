import { expect, it } from 'vitest';
import { browserFixtureEnvironment } from '../e2e/local-environment';
it('pairs production-like browser fixtures with only their own isolated dependencies', () => {
  const env = {
    APP_MODE: 'ci',
    PUBLIC_ORIGIN: 'https://localhost:3447',
    MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:synthetic@127.0.0.1:55449/projet9_local',
    MAILPIT_URL: 'http://127.0.0.1:18027',
  };
  expect(browserFixtureEnvironment(env).mailpitOrigin).toBe(env.MAILPIT_URL);
  for (const patch of [
    { PUBLIC_ORIGIN: 'https://example.test' },
    { MAILPIT_URL: 'http://localhost:18025' },
    {
      MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:synthetic@example.test:55449/projet9_local',
    },
    { APP_MODE: 'production' },
  ])
    expect(() => browserFixtureEnvironment({ ...env, ...patch })).toThrow(
      'ISOLATED_LOCAL_BROWSER_FIXTURES_REQUIRED',
    );
});
