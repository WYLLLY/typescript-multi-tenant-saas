import 'dotenv/config';
import {
  artifactPath,
  backupKey,
  MAX_BACKUP_BYTES,
  readPrivate,
} from '../packages/operations/archive';
import { operationConfig } from '../packages/operations/config';
import { restoreDatabase } from '../packages/operations/database';
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--archive') throw new Error('ARGUMENTS_REFUSED');
  const config = operationConfig(),
    archive = readPrivate(artifactPath(args[1]!), MAX_BACKUP_BYTES + 2048),
    key = backupKey();
  try {
    const result = await restoreDatabase(config, archive, key);
    process.stdout.write(
      JSON.stringify({
        profile: 'LOCAL_SIMULATION_ONLY',
        target: result.target,
        elapsedMs: result.elapsedMs,
      }) + '\n',
    );
  } finally {
    key.fill(0);
  }
}
void main().catch(() => {
  process.stderr.write(
    'Local restore refused or failed; source and existing databases preserved.\n',
  );
  process.exitCode = 1;
});
