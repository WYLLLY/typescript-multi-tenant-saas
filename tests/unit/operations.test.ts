import { afterEach, expect, it, vi } from 'vitest';
import { localDatabase, operationConfig } from '../../packages/operations/config';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, chmodSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  encryptArchive,
  decryptArchive,
  MAX_BACKUP_BYTES,
  createBackupKey,
  backupKey,
  artifactPath,
  writeExclusive,
  readPrivate,
} from '../../packages/operations/archive';
afterEach(() => vi.unstubAllEnvs());
it('refuses remote, alternate-profile and PostgreSQL parameter-override targets before opening a connection', () => {
  for (const value of [
    'postgresql://p9_migrator:synthetic@synthetic.invalid:55439/projet9_local',
    'postgresql://p9_migrator:synthetic@127.0.0.1:5432/projet9_local',
    'postgresql://p9_migrator:synthetic@127.0.0.1:55439/unrelated',
    'postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local?host=synthetic.invalid',
  ])
    expect(() => localDatabase(value)).toThrow('LOCAL_DATABASE_REQUIRED');
});
it('allows only the explicit PG18 local profiles and minted database names', () => {
  expect(
    localDatabase('postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local').container,
  ).toBe('projet9-db-1');
  expect(
    localDatabase(
      'postgresql://p9_migrator:synthetic@localhost:55449/projet9_m7_restore_0123456789abcdef01234567?schema=public',
    ).container,
  ).toBe('projet9-m7-db-1');
  for (const suffix of [
    '?host=synthetic.invalid',
    '?database=other',
    '?schema=public&schema=public',
    '#fragment',
    '?schema=other',
  ])
    expect(() =>
      localDatabase(`postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local${suffix}`),
    ).toThrow('LOCAL_DATABASE_REQUIRED');
});
it('allows Docker default only as an explicit CI profile and never accepts arbitrary contexts', () => {
  const env = {
    APP_MODE: 'local',
    BILLING_MODE: 'simulation',
    MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local',
  };
  expect(operationConfig(env).dockerContext).toBe('colima-apiqa');
  expect(() => operationConfig({ ...env, OPERATIONS_DOCKER_CONTEXT: 'default' })).toThrow(
    'LOCAL_DOCKER_CONTEXT_REQUIRED',
  );
  expect(
    operationConfig({ ...env, APP_MODE: 'ci', OPERATIONS_DOCKER_CONTEXT: 'default' }).dockerContext,
  ).toBe('default');
  expect(() =>
    operationConfig({ ...env, APP_MODE: 'ci', OPERATIONS_DOCKER_CONTEXT: 'remote' }),
  ).toThrow('LOCAL_DOCKER_CONTEXT_REQUIRED');
  expect(() => operationConfig({ ...env, APP_MODE: 'production' })).toThrow(
    'LOCAL_SIMULATION_REQUIRED',
  );
});
it('authenticates complete AES256GCM archives and metadata before releasing plaintext', () => {
  const key = randomBytes(32),
    plaintext = Buffer.from('PGDMP synthetic private fixture'),
    first = encryptArchive(plaintext, key, 'projet9_local'),
    second = encryptArchive(plaintext, key, 'projet9_local');
  expect(first.equals(second)).toBe(false);
  expect(first.includes(plaintext)).toBe(false);
  expect(decryptArchive(first, key).plaintext).toEqual(plaintext);
  expect(() => decryptArchive(first, randomBytes(32))).toThrow('BACKUP_AUTHENTICATION_FAILED');
  for (const offset of [0, 11, 20, first.length - 17, first.length - 1]) {
    const changed = Buffer.from(first);
    changed[offset] ^= 1;
    expect(() => decryptArchive(changed, key)).toThrow('BACKUP_AUTHENTICATION_FAILED');
  }
  for (const length of [0, 20, first.length - 1])
    expect(() => decryptArchive(first.subarray(0, length), key)).toThrow(
      'BACKUP_AUTHENTICATION_FAILED',
    );
  expect(() => encryptArchive(Buffer.alloc(MAX_BACKUP_BYTES + 1), key, 'projet9_local')).toThrow(
    'BACKUP_INPUT_INVALID',
  );
});
it('creates exclusive private key/archive files and refuses symlinks, existing targets and weak permissions', () => {
  const root = mkdtempSync(join(tmpdir(), 'p9-operations-'));
  try {
    const key = createBackupKey(root);
    expect(statSync(key).mode & 0o777).toBe(0o600);
    expect(backupKey(root)).toHaveLength(32);
    expect(() => createBackupKey(root)).toThrow();
    const name = 'backup_0123456789abcdef01234567.p9backup',
      file = artifactPath(name, root);
    writeExclusive(file, Buffer.from('ciphertext'));
    expect(readPrivate(file, 64).toString()).toBe('ciphertext');
    expect(() => writeExclusive(file, Buffer.from('overwrite'))).toThrow();
    expect(readFileSync(file).toString()).toBe('ciphertext');
    chmodSync(file, 0o644);
    expect(() => readPrivate(file, 64)).toThrow('ARTIFACT_PATH_REFUSED');
    const link = artifactPath('backup_aaaaaaaaaaaaaaaaaaaaaaaa.p9backup', root);
    symlinkSync(file, link);
    expect(() => readPrivate(link, 64)).toThrow();
    expect(() => writeExclusive(link, Buffer.alloc(1))).toThrow();
    expect(() => artifactPath('../escape', root)).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
it('refuses reuse of the session encryption key as a backup key', () => {
  const root = mkdtempSync(join(tmpdir(), 'p9-key-separation-'));
  try {
    const file = createBackupKey(root);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', readFileSync(file).toString('hex'));
    expect(() => backupKey(root)).toThrow('BACKUP_KEY_MUST_BE_DISTINCT');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('requires the explicit test profile for the isolated audit database', () => {
  const audit = {
    APP_MODE: 'test',
    BILLING_MODE: 'simulation',
    AUDIT_DATABASE_PROFILE: 'isolated',
    OPERATIONS_DOCKER_CONTEXT: 'colima-audit-fix-1216',
    MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:fixture@127.0.0.1:55619/projet9_local',
  };
  expect(operationConfig(audit)).toMatchObject({
    port: 55619,
    container: 'projet9-audit-db-1',
    dockerContext: 'colima-audit-fix-1216',
  });
  expect(() => operationConfig({ ...audit, APP_MODE: 'local' })).toThrow();
  expect(() => operationConfig({ ...audit, OPERATIONS_DOCKER_CONTEXT: 'remote' })).toThrow();
});
