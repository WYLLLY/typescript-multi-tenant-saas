import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** Synthetic public Caddy configurations only; never use for credentials. */
export async function createLogProbeFixtures(config, parent) {
  const baseline = config.replace(/\s*log\s*\{\s*output discard\s*\}/, '');
  if (baseline === config) throw new Error('EDGE_PRIVATE_LOG_POLICY_MISSING');
  const directory = await mkdtemp(join(parent, 'edge-log-fixture-'));
  await chmod(directory, 0o700);
  const baselinePath = join(directory, 'Caddyfile.baseline');
  const fixedPath = join(directory, 'Caddyfile.fixed');
  try {
    await writeFile(baselinePath, baseline, { flag: 'wx', mode: 0o644 });
    await writeFile(fixedPath, config, { flag: 'wx', mode: 0o644 });
    // Explicit chmod defeats a restrictive host umask for these public fixtures.
    // Only the individual read-only file is mounted; the host parent stays0700.
    await chmod(baselinePath, 0o644);
    await chmod(fixedPath, 0o644);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    directory,
    baselinePath,
    fixedPath,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}
