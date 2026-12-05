import 'dotenv/config';
import { operationConfig } from '../packages/operations/config';
import { migrationRestoreDrill } from '../packages/operations/drill';
async function main() {
  if (process.argv.length !== 2) throw new Error('ARGUMENTS_REFUSED');
  process.stdout.write(JSON.stringify(await migrationRestoreDrill(operationConfig())) + '\n');
}
void main().catch(() => {
  process.stderr.write(
    'Local migration/restore drill failed; inspect redacted gate results. No credentials printed.\n',
  );
  process.exitCode = 1;
});
