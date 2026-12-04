import 'dotenv/config';
import { BillingWorker } from '../apps/worker/src/billing-worker';

/** Local recovery only: never assigns a tenant using untrusted event metadata. */
export async function replayBilling(args: string[]) {
  if (
    args.length !== 2 ||
    !['--organization', '--unknown-event'].includes(args[0] ?? '') ||
    !process.env.QUEUE_DATABASE_URL ||
    !process.env.BILLING_DATABASE_URL
  )
    throw new Error('Use exactly --organization UUID or --unknown-event SYNTHETIC_EVENT_ID');
  for (const setting of ['QUEUE_DATABASE_URL', 'BILLING_DATABASE_URL', 'SIMULATOR_DATABASE_URL']) {
    const url = new URL(process.env[setting] ?? '');
    const parameters = [...url.searchParams];
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !/^\/(projet9|project9)[a-z0-9_]*$/.test(url.pathname) ||
      url.hash ||
      (parameters.length !== 0 &&
        (parameters.length !== 1 ||
          parameters[0]![0] !== 'schema' ||
          parameters[0]![1] !== 'public'))
    )
      throw new Error('Billing replay requires an explicit local Project 9 database');
  }
  const worker = new BillingWorker(
    process.env.QUEUE_DATABASE_URL,
    process.env.BILLING_DATABASE_URL,
  );
  try {
    if (args[0] === '--organization') await worker.replayFailed(args[1]!);
    else if ((await worker.replayUnknownEvent(args[1]!)) !== 1)
      throw new Error('No matching quarantined or failed unknown synthetic event');
  } finally {
    await worker.close();
  }
}
if (require.main === module)
  void replayBilling(process.argv.slice(2)).catch(() => {
    process.stderr.write(
      'Local billing replay refused or failed; no billing reservation was released.\n',
    );
    process.exitCode = 1;
  });
