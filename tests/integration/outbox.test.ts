import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { encryptPayload } from '../../apps/api/src/jobs/encryption';
import { OutboxWorker, type EmailPayload } from '../../apps/worker/src/outbox-worker';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const queues: string[] = [];
const workers: OutboxWorker[] = [];
function make(send: (mail: EmailPayload) => Promise<void>, queueName: string) {
  const worker = new OutboxWorker(process.env.QUEUE_DATABASE_URL!, send, queueName);
  workers.push(worker);
  return worker;
}
async function enqueue(
  queueName: string,
  expiresAt = new Date(Date.now() + 3600000).toISOString(),
) {
  queues.push(queueName);
  const result = await owner.query(
    "INSERT INTO outbox_jobs(queue_name,kind,encrypted_payload) VALUES($1,'EMAIL',$2) RETURNING id",
    [
      queueName,
      encryptPayload({
        to: 'synthetic@example.test',
        subject: 'Fixture',
        text: 'Synthetic verification message',
        expiresAt,
      }),
    ],
  );
  return result.rows[0].id as string;
}
afterAll(async () => {
  for (const worker of workers) await worker.close();
  await owner.query('DELETE FROM outbox_jobs WHERE queue_name=ANY($1::text[])', [queues]);
  await owner.end();
});

describe('durable email outbox on actual PostgreSQL', () => {
  it('claims once, sends outside its transaction and marks DONE durably', async () => {
    const queue = randomUUID(),
      id = await enqueue(queue);
    const send = vi.fn(async () => {
      expect(
        (await owner.query('SELECT state FROM outbox_jobs WHERE id=$1', [id])).rows[0].state,
      ).toBe('PROCESSING');
      await owner.query('SELECT id FROM outbox_jobs WHERE id=$1 FOR UPDATE NOWAIT', [id]);
    });
    const worker = make(send, queue);
    expect((await worker.runOnce()).claimed).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      (await owner.query('SELECT state,attempts,lease_fence FROM outbox_jobs WHERE id=$1', [id]))
        .rows[0],
    ).toMatchObject({ state: 'DONE', attempts: 1, lease_fence: 1 });
    expect((await worker.runOnce()).claimed).toBe(false);
  });
  it('uses SKIP LOCKED to prevent two simultaneous workers sending one claim', async () => {
    const queue = randomUUID();
    await enqueue(queue);
    const send = vi.fn(async () => {});
    const result = await Promise.all([make(send, queue).runOnce(), make(send, queue).runOnce()]);
    expect(result.filter((r) => r.claimed)).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('retries failures without storing provider error text and stops after ten attempts', async () => {
    const queue = randomUUID(),
      id = await enqueue(queue);
    const worker = make(async () => {
      throw new Error('Untrusted provider detail that must not be persisted');
    }, queue);
    await worker.runOnce();
    const first = (
      await owner.query('SELECT state,attempts,last_error FROM outbox_jobs WHERE id=$1', [id])
    ).rows[0];
    expect(first).toMatchObject({
      state: 'PENDING',
      attempts: 1,
      last_error: 'EMAIL_DELIVERY_FAILED',
    });
    await owner.query(
      "UPDATE outbox_jobs SET attempts=9,available_at=now()-interval '1 second' WHERE id=$1",
      [id],
    );
    await worker.runOnce();
    expect(
      (await owner.query('SELECT state,attempts FROM outbox_jobs WHERE id=$1', [id])).rows[0],
    ).toMatchObject({ state: 'FAILED', attempts: 10 });
    expect((await worker.runOnce()).claimed).toBe(false);
  });
  it('never sends an expired one-time link', async () => {
    const queue = randomUUID(),
      id = await enqueue(queue, new Date(Date.now() - 10000).toISOString());
    const send = vi.fn(async () => {});
    await make(send, queue).runOnce();
    expect(send).not.toHaveBeenCalled();
    expect(
      (await owner.query('SELECT state FROM outbox_jobs WHERE id=$1', [id])).rows[0].state,
    ).toBe('EXPIRED');
  });
  it('fences out an old worker after lease expiry and another claim', async () => {
    const queue = randomUUID(),
      id = await enqueue(queue);
    let release!: () => void, entered!: () => void;
    const started = new Promise<void>((r) => {
      entered = r;
    });
    const hold = new Promise<void>((r) => {
      release = r;
    });
    const first = make(async () => {
      entered();
      await hold;
    }, queue).runOnce();
    await started;
    await owner.query("UPDATE outbox_jobs SET lease_until=now()-interval '1 second' WHERE id=$1", [
      id,
    ]);
    const second = await make(async () => {}, queue).runOnce();
    expect(second.claimed).toBe(true);
    release();
    expect((await first).outcome).toBe('STALE');
    expect(
      (await owner.query('SELECT state,attempts,lease_fence FROM outbox_jobs WHERE id=$1', [id]))
        .rows[0],
    ).toMatchObject({ state: 'DONE', attempts: 2, lease_fence: 2 });
  });
});
