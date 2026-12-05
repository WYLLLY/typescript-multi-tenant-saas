import 'dotenv/config';
import { basename } from 'node:path';
import { seedDemo } from '../packages/operations/src/demo';
async function main() {
  if (process.argv.length !== 2) throw new Error('DEMO_ARGUMENTS_REFUSED');
  const result = await seedDemo();
  process.stdout.write(
    `Local synthetic A/B demo created. Credentials are in ignored 0600 .local/operations/${basename(result.path)}; no secrets printed.\n`,
  );
}
void main().catch((error) => {
  const code =
    error instanceof Error && /^DEMO_[A-Z_]+$/.test(error.message)
      ? error.message
      : 'LOCAL_DEMO_SEED_FAILED';
  process.stderr.write(`${code}: existing data and any credential receipt were preserved.\n`);
  process.exitCode = 1;
});
