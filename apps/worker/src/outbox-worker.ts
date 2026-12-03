import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { decryptPayload } from '../../api/src/jobs/encryption';

const emailSchema = z
  .object({
    to: z.email(),
    subject: z
      .string()
      .min(1)
      .max(200)
      .refine((v) => !/[\r\n]/.test(v)),
    text: z.string().min(1).max(20000),
    expiresAt: z.iso.datetime(),
  })
  .strict();
export type EmailPayload = z.infer<typeof emailSchema>;
interface Claim {
  id: string;
  encrypted_payload: string;
  attempts: number;
  lease_fence: number;
}

export class OutboxWorker {
  private readonly db: PrismaClient;
  constructor(
    url: string,
    private readonly send: (mail: EmailPayload) => Promise<void>,
    private readonly queueName = 'mail',
  ) {
    this.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
  }
  private async claim(): Promise<Claim | undefined> {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE outbox_jobs SET state='FAILED',lease_until=NULL,last_error='ATTEMPTS_EXHAUSTED',updated_at=now()
    WHERE queue_name=${this.queueName} AND attempts>=10 AND (state='PENDING' OR (state='PROCESSING' AND lease_until<=now()))`;
        const [job] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM outbox_jobs WHERE queue_name=${this.queueName} AND kind='EMAIL'
    AND attempts<10 AND ((state='PENDING' AND available_at<=now()) OR (state='PROCESSING' AND lease_until<=now()))
    ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1`;
        if (!job) return undefined;
        const [claim] = await tx.$queryRaw<
          Claim[]
        >`UPDATE outbox_jobs SET state='PROCESSING',attempts=attempts+1,
    lease_fence=lease_fence+1,lease_until=now()+interval '60 seconds',updated_at=now()
    WHERE id=${job.id}::uuid RETURNING id,encrypted_payload,attempts,lease_fence`;
        return claim;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  private async finish(
    job: Claim,
    state: string,
    error: string | null,
    delay = 0,
  ): Promise<boolean> {
    const changed = await this.db
      .$executeRaw`UPDATE outbox_jobs SET state=${state},last_error=${error},
   available_at=now()+(${delay}::double precision*interval '1 millisecond'),lease_until=NULL,updated_at=now()
   WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>now()`;
    return changed === 1;
  }
  async runOnce(): Promise<{ claimed: boolean; outcome?: string }> {
    const job = await this.claim();
    if (!job) return { claimed: false };
    let mail: EmailPayload;
    try {
      mail = emailSchema.parse(decryptPayload(job.encrypted_payload));
    } catch {
      return {
        claimed: true,
        outcome: (await this.finish(job, 'FAILED', 'INVALID_EMAIL_PAYLOAD')) ? 'FAILED' : 'STALE',
      };
    }
    if (Date.parse(mail.expiresAt) <= Date.now())
      return {
        claimed: true,
        outcome: (await this.finish(job, 'EXPIRED', null)) ? 'EXPIRED' : 'STALE',
      };
    const heartbeat = setInterval(() => {
      void this.db.$executeRaw`UPDATE outbox_jobs SET lease_until=now()+interval '60 seconds'
    WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>now()`.catch(
        () => undefined,
      );
    }, 20000);
    heartbeat.unref();
    try {
      // The claim transaction has COMMITTED. No DB lock is held during SMTP.
      await this.send(mail);
      return { claimed: true, outcome: (await this.finish(job, 'DONE', null)) ? 'DONE' : 'STALE' };
    } catch {
      const final = job.attempts >= 10;
      const delay = Math.min(3600000, 1000 * 2 ** job.attempts) + randomInt(0, 1000);
      const state = final ? 'FAILED' : 'PENDING';
      return {
        claimed: true,
        outcome: (await this.finish(job, state, 'EMAIL_DELIVERY_FAILED', delay)) ? state : 'STALE',
      };
    } finally {
      clearInterval(heartbeat);
    }
  }
  async close(): Promise<void> {
    await this.db.$disconnect();
  }
}
