import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomInt } from 'node:crypto';
import { encryptPayload } from '../jobs/encryption';
import { resolveEntitlements } from '../entitlements/policy';
import type { BillingAccount, BillingOperation } from './repository';
import type { ProviderSnapshot, ProviderSession } from './types';
type Tx = Prisma.TransactionClient;
export interface BillingClaim {
  id: string;
  organization_id: string | null;
  kind: string;
  encrypted_payload: string;
  attempts: number;
  lease_fence: number;
}
export interface InboxClaim {
  id: string;
  customer_id: string;
  attempts: number;
  lease_fence: number;
}
export class BillingQueueRepository {
  readonly db: PrismaClient;
  constructor(url: string) {
    this.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
  }
  async job() {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`WITH expired AS (SELECT id FROM outbox_jobs WHERE queue_name='billing' AND attempts>=10 AND (state='PENDING' OR(state='PROCESSING' AND lease_until<=clock_timestamp())) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 50) UPDATE outbox_jobs jobs SET state='FAILED',lease_until=NULL,last_error='ATTEMPTS_EXHAUSTED' FROM expired WHERE jobs.id=expired.id`;
      const [r] = await tx.$queryRaw<
        BillingClaim[]
      >`WITH candidate AS(SELECT id FROM outbox_jobs WHERE queue_name='billing' AND kind IN ('BILLING_OPERATION','BILLING_SYNC') AND attempts<10 AND ((state='PENDING' AND available_at<=clock_timestamp()) OR(state='PROCESSING' AND lease_until<=clock_timestamp())) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE outbox_jobs j SET state='PROCESSING',attempts=attempts+1,lease_fence=lease_fence+1,lease_until=clock_timestamp()+interval '60 seconds' FROM candidate c WHERE j.id=c.id RETURNING j.id,j.organization_id,j.kind,j.encrypted_payload,j.attempts,j.lease_fence`;
      return r;
    });
  }
  async inbox() {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`WITH expired AS (SELECT id FROM webhook_inbox WHERE attempts>=10 AND (state IN ('PENDING','QUARANTINED') OR(state='PROCESSING' AND lease_until<=clock_timestamp())) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 50) UPDATE webhook_inbox inbox SET state='FAILED',lease_until=NULL,last_error='ATTEMPTS_EXHAUSTED' FROM expired WHERE inbox.id=expired.id`;
      const [r] = await tx.$queryRaw<
        InboxClaim[]
      >`WITH candidate AS(SELECT id FROM webhook_inbox WHERE attempts<10 AND ((state IN ('PENDING','QUARANTINED') AND available_at<=clock_timestamp()) OR(state='PROCESSING' AND lease_until<=clock_timestamp())) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE webhook_inbox j SET state='PROCESSING',attempts=attempts+1,lease_fence=lease_fence+1,lease_until=clock_timestamp()+interval '60 seconds' FROM candidate c WHERE j.id=c.id RETURNING j.id,j.customer_id,j.attempts,j.lease_fence`;
      return r;
    });
  }
  async map(event: InboxClaim) {
    const [r] = await this.db.$queryRaw<
      { org: string | null }[]
    >`SELECT public.billing_customer_org(${event.customer_id}) AS org`;
    if (r?.org)
      await this.db
        .$executeRaw`UPDATE webhook_inbox SET organization_id=${r.org}::uuid WHERE id=${event.id}::uuid AND lease_fence=${event.lease_fence} AND state='PROCESSING' AND lease_until>clock_timestamp()`;
    return r?.org ?? null;
  }
  async finishInbox(event: InboxClaim, unknown: boolean) {
    await this.db
      .$executeRaw`UPDATE webhook_inbox SET state=${event.attempts >= 10 ? 'FAILED' : unknown ? 'QUARANTINED' : 'PENDING'},lease_until=NULL,last_error=${unknown ? 'UNKNOWN_CUSTOMER' : 'INBOX_FAILED'},available_at=clock_timestamp()+(${Math.min(3600000, 1000 * 2 ** event.attempts) + randomInt(0, 1000)}::double precision*interval '1 millisecond') WHERE id=${event.id}::uuid AND state='PROCESSING' AND lease_fence=${event.lease_fence} AND lease_until>clock_timestamp()`;
  }
  async finish(
    job: BillingClaim,
    state: 'DONE' | 'FAILED' | 'PENDING',
    error: string | null = null,
  ) {
    return (
      (await this.db
        .$executeRaw`UPDATE outbox_jobs SET state=${state},lease_until=NULL,last_error=${error},available_at=clock_timestamp()+(${Math.min(3600000, 1000 * 2 ** job.attempts) + randomInt(0, 1000)}::double precision*interval '1 millisecond') WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>clock_timestamp()`) ===
      1
    );
  }
  async heartbeat(job: BillingClaim) {
    await this.db
      .$executeRaw`UPDATE outbox_jobs SET lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>clock_timestamp()`;
  }
  async replay(org: string) {
    await this.db
      .$executeRaw`UPDATE outbox_jobs SET state='PENDING',attempts=0,available_at=clock_timestamp(),lease_until=NULL,last_error=NULL WHERE queue_name='billing' AND organization_id=${org}::uuid AND state='FAILED'`;
    await this.db
      .$executeRaw`UPDATE webhook_inbox SET state='PENDING',attempts=0,available_at=clock_timestamp(),lease_until=NULL,last_error=NULL WHERE organization_id=${org}::uuid AND state='FAILED'`;
  }
  async replayUnknown(eventId: string) {
    return this.db
      .$executeRaw`UPDATE webhook_inbox SET state='PENDING',attempts=0,available_at=clock_timestamp(),lease_until=NULL,last_error=NULL WHERE event_id=${eventId} AND organization_id IS NULL AND account='acct_sim_workspace' AND live_mode=false AND state IN ('FAILED','QUARANTINED')`;
  }
  async close() {
    await this.db.$disconnect();
  }
}
export class BillingSystemRepository {
  readonly db: PrismaClient;
  /** Synthetic test barrier; runs while the organization lock protects coalescing. */
  beforeBusyRetry?: () => Promise<void>;
  constructor(url: string) {
    this.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
  }
  private transaction<T>(org: string, fn: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.organization_id',${org},true)`;
        await tx.$executeRaw`SET LOCAL lock_timeout='2s'`;
        await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org}::uuid FOR UPDATE`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 },
    );
  }
  private async account(tx: Tx, org: string) {
    const [a] = await tx.$queryRaw<
      BillingAccount[]
    >`SELECT * FROM billing_accounts WHERE organization_id=${org}::uuid FOR UPDATE`;
    return a!;
  }
  private async accountLeaseActive(tx: Tx, org: string) {
    // Evaluate the time after the caller has acquired the account lock.
    const [lease] = await tx.$queryRaw<{ active: boolean }[]>`
      SELECT coalesce(lease_until>clock_timestamp(),false) AS active
      FROM billing_accounts WHERE organization_id=${org}::uuid
    `;
    return lease?.active === true;
  }
  private async jobValid(tx: Tx, job: BillingClaim) {
    const [r] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM outbox_jobs WHERE id=${job.id}::uuid AND organization_id=${job.organization_id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>clock_timestamp() FOR UPDATE`;
    return Boolean(r);
  }
  private async done(tx: Tx, job: BillingClaim) {
    const changed =
      await tx.$executeRaw`UPDATE outbox_jobs SET state='DONE',lease_until=NULL,last_error=NULL WHERE id=${job.id}::uuid AND lease_fence=${job.lease_fence} AND state='PROCESSING' AND lease_until>clock_timestamp()`;
    if (changed !== 1) throw new Error('BILLING_LEASE_LOST');
  }
  private async sync(tx: Tx, org: string, generation: number, delay = 0, attempts = 0) {
    const [existing] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM outbox_jobs WHERE organization_id=${org}::uuid AND queue_name='billing' AND kind='BILLING_SYNC' AND state='PENDING' ORDER BY available_at,id FOR UPDATE LIMIT 1`;
    if (existing) {
      await tx.$executeRaw`UPDATE outbox_jobs SET encrypted_payload=${encryptPayload({ generation })},attempts=${attempts},available_at=LEAST(available_at,clock_timestamp()+(${delay}::double precision*interval '1 millisecond')) WHERE id=${existing.id}::uuid`;
      return;
    }
    await tx.$executeRaw`INSERT INTO outbox_jobs(organization_id,queue_name,kind,encrypted_payload,attempts,available_at) VALUES(${org}::uuid,'billing','BILLING_SYNC',${encryptPayload({ generation })},${attempts},clock_timestamp()+(${delay}::double precision*interval '1 millisecond'))`;
  }
  async dirty(org: string, event: InboxClaim) {
    return this.transaction(org, async (tx) => {
      const [r] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM webhook_inbox WHERE id=${event.id}::uuid AND organization_id=${org}::uuid AND state='PROCESSING' AND lease_fence=${event.lease_fence} AND lease_until>clock_timestamp() FOR UPDATE`;
      if (!r) return false;
      const a = await this.account(tx, org);
      await tx.$executeRaw`UPDATE billing_accounts SET sync_generation=sync_generation+1,lease_fence=lease_fence+1,lease_until=NULL WHERE organization_id=${org}::uuid`;
      await this.sync(tx, org, a.sync_generation + 1);
      const completed =
        await tx.$executeRaw`UPDATE webhook_inbox SET state='DONE',lease_until=NULL,last_error=NULL WHERE id=${event.id}::uuid AND lease_fence=${event.lease_fence} AND state='PROCESSING' AND lease_until>clock_timestamp()`;
      if (completed !== 1) throw new Error('INBOX_LEASE_LOST');
      return true;
    });
  }
  async operation(job: BillingClaim, id: string) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return null;
      const [op] = await tx.$queryRaw<
        BillingOperation[]
      >`SELECT * FROM billing_operations WHERE id=${id}::uuid AND organization_id=${job.organization_id}::uuid FOR UPDATE`;
      if (!op) {
        await this.done(tx, job);
        return null;
      }
      const a = await this.account(tx, job.organization_id!);
      if (['OPEN', 'COMPLETED', 'EXPIRED', 'FAILED'].includes(op.state)) {
        await this.done(tx, job);
        return null;
      }
      await tx.$executeRaw`UPDATE billing_operations SET state='PROCESSING',updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      return { op, account: a };
    });
  }
  async customer(job: BillingClaim, customer: string) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return false;
      await tx.$executeRaw`UPDATE billing_accounts SET customer_id=${customer} WHERE organization_id=${job.organization_id}::uuid AND (customer_id IS NULL OR customer_id=${customer})`;
      return true;
    });
  }
  async session(job: BillingClaim, op: BillingOperation, session: ProviderSession, origin: string) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return false;
      const a = await this.account(tx, job.organization_id!);
      const url = `${origin}/organizations/${job.organization_id}/billing?operation=${op.id}`;
      await tx.$executeRaw`UPDATE billing_operations SET state='OPEN',provider_id=${session.id},encrypted_result=${encryptPayload({ url })},expires_at=${session.expiresAt},updated_at=clock_timestamp() WHERE id=${op.id}::uuid AND organization_id=${job.organization_id}::uuid`;
      await this.sync(tx, job.organization_id!, a.sync_generation);
      await this.done(tx, job);
      return true;
    });
  }
  async unknown(job: BillingClaim, id: string) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return;
      await tx.$executeRaw`UPDATE billing_operations SET state='UNKNOWN',updated_at=clock_timestamp() WHERE id=${id}::uuid AND organization_id=${job.organization_id}::uuid`;
    });
  }
  async claimSync(job: BillingClaim, generation: number) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return null;
      const a = await this.account(tx, job.organization_id!);
      if (a.sync_generation !== generation) {
        await this.done(tx, job);
        return null;
      }
      if (!a.customer_id) {
        await this.done(tx, job);
        return null;
      }
      if (await this.accountLeaseActive(tx, job.organization_id!)) {
        await this.beforeBusyRetry?.();
        await this.retrySyncWithin(tx, job, generation, 'ACCOUNT_LEASE_BUSY');
        return null;
      }
      const fence = a.lease_fence + 1;
      await tx.$executeRaw`UPDATE billing_accounts SET lease_fence=${fence},lease_until=clock_timestamp()+interval '60 seconds' WHERE organization_id=${job.organization_id}::uuid`;
      return { account: a, generation, fence };
    });
  }
  async heartbeat(org: string, generation: number, fence: number) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.organization_id',${org},true)`;
      await tx.$executeRaw`UPDATE billing_accounts SET lease_until=clock_timestamp()+interval '60 seconds' WHERE organization_id=${org}::uuid AND sync_generation=${generation} AND lease_fence=${fence} AND lease_until>clock_timestamp()`;
    });
  }
  private async retrySyncWithin(tx: Tx, job: BillingClaim, generation: number, error: string) {
    if (job.attempts >= 10) {
      const n =
        await tx.$executeRaw`UPDATE outbox_jobs SET state='FAILED',lease_until=NULL,last_error='ATTEMPTS_EXHAUSTED' WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>clock_timestamp()`;
      if (n !== 1) throw new Error('BILLING_LEASE_LOST');
      return;
    }
    await this.sync(
      tx,
      job.organization_id!,
      generation,
      Math.min(3600000, 1000 * 2 ** job.attempts) + randomInt(0, 1000),
      job.attempts,
    );
    await this.done(tx, job);
    await tx.$executeRaw`UPDATE outbox_jobs SET last_error=${error} WHERE organization_id=${job.organization_id}::uuid AND kind='BILLING_SYNC' AND state='PENDING'`;
  }
  async retrySync(job: BillingClaim, generation: number) {
    return this.transaction(job.organization_id!, async (tx) => {
      if (!(await this.jobValid(tx, job))) return;
      const a = await this.account(tx, job.organization_id!);
      if (a.sync_generation !== generation) {
        await this.done(tx, job);
        return;
      }
      await this.retrySyncWithin(tx, job, generation, 'BILLING_SYNC_RETRY');
    });
  }
  async release(org: string, generation: number, fence: number) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.organization_id',${org},true)`;
      await tx.$executeRaw`UPDATE billing_accounts SET lease_until=NULL WHERE organization_id=${org}::uuid AND sync_generation=${generation} AND lease_fence=${fence}`;
    });
  }
  async apply(job: BillingClaim, generation: number, fence: number, truth: ProviderSnapshot) {
    return this.transaction(job.organization_id!, async (tx) => {
      const a = await this.account(tx, job.organization_id!);
      if (
        !(await this.jobValid(tx, job)) ||
        a.sync_generation !== generation ||
        a.lease_fence !== fence ||
        !(await this.accountLeaseActive(tx, job.organization_id!))
      )
        return false;
      const live = truth.subscriptions.filter((s) => s.status !== 'canceled');
      if (live.length > 1) {
        await tx.$executeRaw`UPDATE billing_accounts SET last_synced_at=NULL,lease_until=NULL WHERE organization_id=${job.organization_id}::uuid`;
        const n =
          await tx.$executeRaw`UPDATE outbox_jobs SET state='FAILED',lease_until=NULL,last_error='DUPLICATE_SUBSCRIPTIONS' WHERE id=${job.id}::uuid AND state='PROCESSING' AND lease_fence=${job.lease_fence} AND lease_until>clock_timestamp()`;
        if (n !== 1) throw new Error('BILLING_LEASE_LOST');
        return true;
      }
      const sub = live[0] ?? truth.subscriptions.find((s) => s.id === a.subscription_id);
      const delinquency =
        sub?.status === 'past_due'
          ? a.status === 'past_due' && a.subscription_id === sub.id && a.delinquency_since
            ? new Date(
                Math.min(
                  a.delinquency_since.getTime(),
                  sub.delinquencySince?.getTime() ?? Date.now(),
                ),
              )
            : sub.delinquencySince
          : null;
      const next = {
        customer_id: truth.customerId,
        status: sub?.status ?? 'free',
        price_id: sub?.priceId ?? null,
        period_end: sub?.periodEnd ?? null,
        cancel_at_period_end: sub?.cancelAtPeriodEnd ?? false,
        delinquency_since: delinquency ?? null,
        last_synced_at: new Date(),
      };
      const plan = resolveEntitlements(next, Date.now()).plan,
        subscription = sub?.id ?? null;
      const changed =
        JSON.stringify([
          a.status,
          a.price_id,
          a.subscription_id,
          a.period_end,
          a.cancel_at_period_end,
          a.delinquency_since,
        ]) !==
        JSON.stringify([
          next.status,
          next.price_id,
          subscription,
          next.period_end,
          next.cancel_at_period_end,
          next.delinquency_since,
        ]);
      await tx.$executeRaw`UPDATE billing_accounts SET plan=${plan},status=${next.status},price_id=${next.price_id},subscription_id=${subscription},period_end=${next.period_end},cancel_at_period_end=${next.cancel_at_period_end},delinquency_since=${next.delinquency_since},last_synced_at=clock_timestamp(),lease_until=NULL WHERE organization_id=${job.organization_id}::uuid`;
      if (changed)
        await tx.$executeRaw`INSERT INTO audit_events(organization_id,actor_type,action,resource_type,resource_id) VALUES(${job.organization_id}::uuid,'SYSTEM','billing.updated','organization',${job.organization_id}::uuid)`;
      if (a.checkout_operation_id) {
        const session = truth.sessions.find((s) => s.operationId === a.checkout_operation_id);
        if (session && session.state === 'COMPLETE')
          await tx.$executeRaw`UPDATE billing_operations SET state='COMPLETED',updated_at=clock_timestamp() WHERE id=${a.checkout_operation_id}::uuid AND organization_id=${job.organization_id}::uuid`;
        if (session?.state === 'EXPIRED')
          await tx.$executeRaw`UPDATE billing_operations SET state='EXPIRED',updated_at=clock_timestamp() WHERE id=${a.checkout_operation_id}::uuid AND organization_id=${job.organization_id}::uuid`;
        if (session && session.state !== 'OPEN' && live.length === 0)
          await tx.$executeRaw`UPDATE billing_accounts SET checkout_operation_id=NULL WHERE organization_id=${job.organization_id}::uuid`;
      }
      for (const session of truth.sessions.filter(
        (s) => s.kind === 'PORTAL' && s.state === 'EXPIRED',
      ))
        await tx.$executeRaw`UPDATE billing_operations SET state='EXPIRED',updated_at=clock_timestamp() WHERE id=${session.operationId}::uuid AND organization_id=${job.organization_id}::uuid AND kind='PORTAL' AND provider_id=${session.id}`;
      await this.sync(tx, job.organization_id!, generation, 15 * 60000);
      await this.done(tx, job);
      return true;
    });
  }
  async close() {
    await this.db.$disconnect();
  }
}
