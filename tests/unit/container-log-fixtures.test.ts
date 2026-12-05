import { mkdtemp, stat, readFile, access, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createLogProbeFixtures } from '../../scripts/container-log-fixtures.mjs';
const config =
  '{\n admin off\n log { output discard }\n}\nhttps://localhost:3447 { tls internal }\n';
it('keeps the host directory private while a different container UID can read each mounted public fixture', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'p9-log-test-'));
  try {
    const fixture = await createLogProbeFixtures(config, parent);
    expect((await stat(fixture.directory)).mode & 0o777).toBe(0o700);
    for (const file of [fixture.baselinePath, fixture.fixedPath])
      expect((await stat(file)).mode & 0o777).toBe(0o644);
    expect(await readFile(fixture.fixedPath, 'utf8')).toBe(config);
    expect(await readFile(fixture.baselinePath, 'utf8')).not.toContain('output discard');
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
it('isolates concurrent invocations and cleans only its own fixture directory', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'p9-log-test-'));
  try {
    const a = await createLogProbeFixtures(config, parent),
      b = await createLogProbeFixtures(config, parent);
    expect(a.directory).not.toBe(b.directory);
    await a.cleanup();
    await a.cleanup();
    await expect(access(a.directory)).rejects.toThrow();
    expect(await readFile(b.fixedPath, 'utf8')).toBe(config);
    await b.cleanup();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
it('rejects a missing discard control before creating any files', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'p9-log-test-'));
  try {
    await expect(createLogProbeFixtures('admin off', parent)).rejects.toThrow(
      'EDGE_PRIVATE_LOG_POLICY_MISSING',
    );
    expect(await readdir(parent)).toEqual([]);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
