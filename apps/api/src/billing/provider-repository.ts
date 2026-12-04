import { randomUUID } from 'node:crypto';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { SIMULATION_PRO_PRICE } from '../entitlements/policy';
import { requestHash } from '../organizations/rules';
import {
  SIMULATION_ACCOUNT,
  type BillingProvider,
  type ProviderSession,
  type ProviderSnapshot,
  type ProviderSubscription,
  type Scenario,
  type SyntheticEvent,
} from './types';
type Tx = Prisma.TransactionClient;
interface SessionRow {
  id: string;
  customer_id: string;
  operation_id: string;
  kind: 'CHECKOUT' | 'PORTAL';
  state: 'OPEN' | 'COMPLETE' | 'EXPIRED';
  subscription_id: string | null;
  expires_at: Date;
}
interface SubRow {
  id: string;
  customer_id: string;
  price_id: string;
  status: 'active' | 'past_due' | 'canceled';
  cancel_at_period_end: boolean;
  period_end: Date;
  delinquency_since: Date | null;
}
const sessionDto = (r: SessionRow): ProviderSession => ({
  id: r.id,
  customerId: r.customer_id,
  operationId: r.operation_id,
  kind: r.kind,
  state: r.state,
  subscriptionId: r.subscription_id,
  expiresAt: r.expires_at,
});
const subDto = (r: SubRow): ProviderSubscription => ({
  id: r.id,
  customerId: r.customer_id,
  priceId: r.price_id,
  status: r.status,
  cancelAtPeriodEnd: r.cancel_at_period_end,
  periodEnd: r.period_end,
  delinquencySince: r.delinquency_since,
});

/** Durable provider test double. No HTTP client or external-service adapter exists. */
export class LocalSimulationProvider implements BillingProvider {
  private readonly db: PrismaClient;
  /** Synthetic integration fault: the simulated provider commits but its response is lost. */
  afterSessionCommit?: () => Promise<void>;
  constructor(url: string) {
    this.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
  }
  private transaction<T>(work: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(work, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 10000,
    });
  }
  async customer(key: string) {
    return this.transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sim-customer:${key}`},0))::text`;
      const [existing] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM billing_sim_customers WHERE request_key=${key}`;
      if (existing) return existing.id;
      const id = `cus_sim_${randomUUID().replaceAll('-', '')}`;
      await tx.$executeRaw`INSERT INTO billing_sim_customers(id,request_key) VALUES(${id},${key})`;
      return id;
    });
  }
  async session(customerId: string, operationId: string, kind: 'CHECKOUT' | 'PORTAL') {
    const result = await this.transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sim-session:${operationId}`},0))::text`;
      const [existing] = await tx.$queryRaw<
        SessionRow[]
      >`SELECT * FROM billing_sim_sessions WHERE operation_id=${operationId}::uuid`;
      if (existing) {
        if (existing.customer_id !== customerId || existing.kind !== kind)
          throw new Error('SIMULATION_INTENT_MISMATCH');
        return sessionDto(existing);
      }
      const id = `${kind === 'CHECKOUT' ? 'cs_test_sim_' : 'bps_sim_'}${randomUUID().replaceAll('-', '')}`;
      const [row] = await tx.$queryRaw<
        SessionRow[]
      >`INSERT INTO billing_sim_sessions(id,customer_id,operation_id,kind,state,expires_at) VALUES(${id},${customerId},${operationId}::uuid,${kind},'OPEN',clock_timestamp()+interval '30 minutes') RETURNING *`;
      return sessionDto(row!);
    });
    await this.afterSessionCommit?.();
    return result;
  }
  async findSession(operationId: string) {
    const [row] = await this.db.$queryRaw<
      SessionRow[]
    >`SELECT * FROM billing_sim_sessions WHERE operation_id=${operationId}::uuid`;
    return row ? sessionDto(row) : null;
  }
  async snapshot(customerId: string): Promise<ProviderSnapshot> {
    return this.transaction(async (tx) => {
      await tx.$executeRaw`UPDATE billing_sim_sessions SET state='EXPIRED' WHERE customer_id=${customerId} AND state='OPEN' AND expires_at<=clock_timestamp()`;
      return {
        customerId,
        sessions: (
          await tx.$queryRaw<
            SessionRow[]
          >`SELECT * FROM billing_sim_sessions WHERE customer_id=${customerId}`
        ).map(sessionDto),
        subscriptions: (
          await tx.$queryRaw<
            SubRow[]
          >`SELECT * FROM billing_sim_subscriptions WHERE customer_id=${customerId} ORDER BY id`
        ).map(subDto),
      };
    });
  }
  async action(operationId: string, scenario: Scenario, key: string): Promise<SyntheticEvent> {
    return this.transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sim-action:${operationId}`},0))::text`;
      const scoped = `action:${operationId}:${key}`,
        hash = requestHash({ scenario });
      const [cached] = await tx.$queryRaw<
        { request_hash: string; result: SyntheticEvent }[]
      >`SELECT request_hash,result FROM billing_sim_requests WHERE key=${scoped}`;
      if (cached) {
        if (cached.request_hash !== hash) throw new Error('SIMULATION_INTENT_MISMATCH');
        return cached.result;
      }
      const [session] = await tx.$queryRaw<
        SessionRow[]
      >`SELECT * FROM billing_sim_sessions WHERE operation_id=${operationId}::uuid FOR UPDATE`;
      if (!session || session.expires_at.getTime() <= Date.now())
        throw new Error('SIMULATION_SESSION_EXPIRED');
      await tx.$queryRaw`SELECT id FROM billing_sim_customers WHERE id=${session.customer_id} FOR UPDATE`;
      const live = await tx.$queryRaw<
        SubRow[]
      >`SELECT * FROM billing_sim_subscriptions WHERE customer_id=${session.customer_id} AND status<>'canceled' ORDER BY id FOR UPDATE`;
      if (live.length > 1) throw new Error('SIMULATION_SUBSCRIPTION_AMBIGUOUS');
      let sub = live[0];
      if (scenario === 'CHECKOUT_SUCCESS') {
        if (session.kind !== 'CHECKOUT' || session.state !== 'OPEN' || sub)
          throw new Error('SIMULATION_STATE_CONFLICT');
        const id = `sub_sim_${randomUUID().replaceAll('-', '')}`;
        [sub] = await tx.$queryRaw<
          SubRow[]
        >`INSERT INTO billing_sim_subscriptions(id,customer_id,price_id,status,period_end) VALUES(${id},${session.customer_id},${SIMULATION_PRO_PRICE},'active',clock_timestamp()+interval '30 days') RETURNING *`;
        await tx.$executeRaw`UPDATE billing_sim_sessions SET state='COMPLETE',subscription_id=${id} WHERE id=${session.id}`;
      } else {
        if (!sub) throw new Error('SIMULATION_SUBSCRIPTION_REQUIRED');
        if (session.kind === 'CHECKOUT' && session.subscription_id !== sub.id)
          throw new Error('SIMULATION_HISTORICAL_CHECKOUT');
        if (scenario === 'REACTIVATE' && (sub.status !== 'active' || !sub.cancel_at_period_end))
          throw new Error('SIMULATION_REACTIVATION_CONFLICT');
        if (scenario === 'PAYMENT_FAILED')
          await tx.$executeRaw`UPDATE billing_sim_subscriptions SET status='past_due',delinquency_since=CASE WHEN status='past_due' THEN delinquency_since ELSE clock_timestamp() END,updated_at=clock_timestamp() WHERE id=${sub.id}`;
        else if (scenario === 'CANCEL_AT_PERIOD_END')
          await tx.$executeRaw`UPDATE billing_sim_subscriptions SET cancel_at_period_end=true,updated_at=clock_timestamp() WHERE id=${sub.id}`;
        else if (scenario === 'CANCEL_NOW')
          await tx.$executeRaw`UPDATE billing_sim_subscriptions SET status='canceled',cancel_at_period_end=false,updated_at=clock_timestamp() WHERE id=${sub.id}`;
        else
          await tx.$executeRaw`UPDATE billing_sim_subscriptions SET status='active',cancel_at_period_end=false,delinquency_since=NULL,updated_at=clock_timestamp() WHERE id=${sub.id}`;
      }
      const event: SyntheticEvent = {
        id: `evt_sim_${randomUUID().replaceAll('-', '')}`,
        object: 'event',
        account: SIMULATION_ACCOUNT,
        livemode: false,
        created: Math.floor(Date.now() / 1000),
        type:
          scenario === 'CHECKOUT_SUCCESS'
            ? 'checkout.session.completed'
            : scenario === 'PAYMENT_FAILED'
              ? 'invoice.payment_failed'
              : scenario === 'INVOICE_PAID'
                ? 'invoice.paid'
                : 'customer.subscription.updated',
        data: { object: { customer: session.customer_id, id: sub!.id, object: 'subscription' } },
      };
      await tx.$executeRaw`INSERT INTO billing_sim_requests(key,request_hash,result) VALUES(${scoped},${hash},${JSON.stringify(event)}::jsonb)`;
      return event;
    });
  }
  async close() {
    await this.db.$disconnect();
  }
}
