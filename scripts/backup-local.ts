import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import {
  artifactPath,
  backupKey,
  createBackupKey,
  writeExclusive,
} from '../packages/operations/archive';
import { operationConfig } from '../packages/operations/config';
import { backupDatabase } from '../packages/operations/database';
async function main() {
  const config = operationConfig(),
    args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--create-key') {
    createBackupKey();
    process.stdout.write(
      'Created distinct ignored 0600 local backup key. Store it separately from archives.\n',
    );
    return;
  }
  if (args.length) throw new Error('ARGUMENTS_REFUSED');
  const key = backupKey();
  try {
    const result = await backupDatabase(config, key),
      name = `backup_${randomBytes(12).toString('hex')}.p9backup`;
    writeExclusive(artifactPath(name), result.archive);
    process.stdout.write(
      JSON.stringify({
        profile: 'LOCAL_SIMULATION_ONLY',
        archive: name,
        dumpBytes: result.dumpBytes,
        elapsedMs: result.elapsedMs,
      }) + '\n',
    );
  } finally {
    key.fill(0);
  }
}
void main().catch(() => {
  process.stderr.write('Local encrypted backup refused or failed; no credentials printed.\n');
  process.exitCode = 1;
});
