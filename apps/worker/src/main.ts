import nodemailer from 'nodemailer';
import { OutboxWorker } from './outbox-worker';
import { BillingWorker } from './billing-worker';

async function main() {
  if (
    !process.env.QUEUE_DATABASE_URL ||
    !process.env.BILLING_DATABASE_URL ||
    !process.env.SIMULATOR_DATABASE_URL ||
    !/^[a-f0-9]{64}$/i.test(process.env.TOKEN_ENCRYPTION_KEY ?? '')
  )
    throw new Error('Missing local worker configuration');
  const host = process.env.SMTP_HOST ?? '127.0.0.1';
  if (process.env.APP_MODE !== 'local' || !['127.0.0.1', 'localhost', 'mail'].includes(host))
    throw new Error('This worker profile only delivers to local Mailpit');
  const smtp = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 11025),
    secure: false,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 15000,
  });
  const worker = new OutboxWorker(process.env.QUEUE_DATABASE_URL, async (mail) => {
    await smtp.sendMail({
      from: 'Workspace Demo <no-reply@example.test>',
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
    });
  });
  const billing = new BillingWorker(
    process.env.QUEUE_DATABASE_URL,
    process.env.BILLING_DATABASE_URL,
  );
  let stopped = false;
  process.on('SIGINT', () => {
    stopped = true;
  });
  process.on('SIGTERM', () => {
    stopped = true;
  });
  console.log('Local Mailpit outbox worker started; no external delivery configured.');
  console.log('SIMULATION billing worker started; no provider network configured.');
  try {
    while (!stopped) {
      let claimed = false;
      try {
        const result = await worker.runOnce();
        claimed ||= result.claimed;
      } catch {
        console.error('OUTBOX_POLL_FAILED');
      }
      // Separate failure boundaries keep local mail outages from starving
      // billing reconciliation (and vice versa). Each claim is lease bounded.
      try {
        const result = await billing.runOnce();
        claimed ||= result.claimed;
      } catch {
        console.error('BILLING_POLL_FAILED');
      }
      if (!claimed) await new Promise((r) => setTimeout(r, 500));
    }
  } finally {
    await Promise.all([worker.close(), billing.close()]);
    smtp.close();
  }
}
main().catch(() => {
  console.error('Worker startup failed; check required local configuration.');
  process.exitCode = 1;
});
