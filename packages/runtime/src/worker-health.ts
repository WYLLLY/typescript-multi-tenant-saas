import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
const profile =
  /^https:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(3443|3447)$/.exec(
    process.env.PUBLIC_ORIGIN ?? '',
  )?.[1] ?? 'test';
export const HEARTBEAT_FILE = `/tmp/projet9-worker-${process.getuid?.() ?? 0}-${profile}/heartbeat.json`;
async function privateDirectory(file: string) {
  const directory = dirname(file);
  await mkdir(directory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
  const stat = await lstat(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error('WORKER_HEALTH_DIRECTORY_INVALID');
  return directory;
}
export async function workerHeartbeat(file = HEARTBEAT_FILE, now = Date.now()) {
  const directory = await privateDirectory(file),
    temporary = join(directory, `${randomUUID()}.tmp`);
  const handle = await open(
    temporary,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await handle.writeFile(JSON.stringify({ version: 1, pid: process.pid, at: now }));
  } finally {
    await handle.close();
  }
  await rename(temporary, file);
}
async function readHeartbeat(file: string) {
  await privateDirectory(file);
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.size > 1024 ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o077) !== 0
    )
      throw new Error('WORKER_HEALTH_FILE_INVALID');
    return JSON.parse(await handle.readFile('utf8')) as {
      version?: number;
      pid?: number;
      at?: number;
    };
  } finally {
    await handle.close();
  }
}
export async function workerHealthy(file = HEARTBEAT_FILE, now = Date.now()) {
  try {
    const value = await readHeartbeat(file);
    if (
      value.version !== 1 ||
      !Number.isSafeInteger(value.pid) ||
      !value.pid ||
      value.pid < 1 ||
      !Number.isSafeInteger(value.at) ||
      value.at === undefined ||
      value.at > now + 5000 ||
      now - value.at >= 120000
    )
      return false;
    process.kill(value.pid, 0);
    return true;
  } catch {
    return false;
  }
}
export async function clearHeartbeat(file = HEARTBEAT_FILE) {
  try {
    if ((await readHeartbeat(file)).pid === process.pid) await unlink(file);
  } catch {
    /* Nothing owned to clear. */
  }
}
if (require.main === module)
  void workerHealthy().then((ok) => {
    process.exitCode = ok ? 0 : 1;
  });
