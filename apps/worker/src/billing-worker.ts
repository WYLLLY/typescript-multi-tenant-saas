import { decryptPayload } from '../../api/src/jobs/encryption';
import {
  BillingQueueRepository,
  BillingSystemRepository,
  type BillingClaim,
} from '../../api/src/billing/worker-repository';
import { LocalSimulationProvider } from '../../api/src/billing/provider-repository';
import { simulationMode, type BillingProvider } from '../../api/src/billing/types';
import { z } from 'zod';
const operationPayload = z.object({ operationId: z.uuid() }).strict();
const syncPayload = z.object({ generation: z.number().int().nonnegative() }).strict();
export class BillingWorker {
  readonly queue: BillingQueueRepository;
  readonly system: BillingSystemRepository;
  readonly provider: BillingProvider;
  /** Controlled synthetic fault after provider response, before local persistence. */
  beforeSessionPersist?: () => Promise<void>;
  /** Controlled synthetic canonical-fetch barrier, outside all DB transactions. */
  afterSnapshotFetch?: () => Promise<void>;
  constructor(queueUrl: string, billingUrl: string, provider?: BillingProvider) {
    simulationMode();
    this.queue = new BillingQueueRepository(queueUrl);
    this.system = new BillingSystemRepository(billingUrl);
    this.provider = provider ?? new LocalSimulationProvider(process.env.SIMULATOR_DATABASE_URL!);
  }
  private async operation(job: BillingClaim) {
    const { operationId } = operationPayload.parse(decryptPayload(job.encrypted_payload));
    const admitted = await this.system.operation(job, operationId);
    if (!admitted) return 'STALE';
    const { op, account } = admitted;
    try {
      const customer =
        account.customer_id ??
        (await this.provider.customer(`organization:${job.organization_id}`));
      if (!(await this.system.customer(job, customer))) return 'STALE';
      let session = await this.provider.findSession(op.id);
      if (!session) {
        if (op.created_at.getTime() + 24 * 3600000 <= Date.now()) {
          await this.system.unknown(job, op.id);
          await this.queue.finish(job, 'FAILED', 'PROVIDER_PROOF_REQUIRED');
          return 'UNKNOWN';
        }
        session = await this.provider.session(customer, op.id, op.kind as 'CHECKOUT' | 'PORTAL');
      }
      await this.beforeSessionPersist?.();
      return (await this.system.session(job, op, session, process.env.PUBLIC_ORIGIN!))
        ? 'OPEN'
        : 'STALE';
    } catch {
      await this.system.unknown(job, op.id);
      await this.queue.finish(
        job,
        job.attempts >= 10 ? 'FAILED' : 'PENDING',
        'PROVIDER_OUTCOME_UNKNOWN',
      );
      return 'UNKNOWN';
    }
  }
  private async sync(job: BillingClaim) {
    const { generation } = syncPayload.parse(decryptPayload(job.encrypted_payload));
    const claim = await this.system.claimSync(job, generation);
    if (!claim) {
      return 'STALE';
    }
    const heartbeat = setInterval(() => {
      void this.system
        .heartbeat(job.organization_id!, generation, claim.fence)
        .catch(() => undefined);
    }, 20000);
    heartbeat.unref();
    try {
      if (!claim.account.customer_id) {
        await this.queue.finish(job, 'DONE');
        return 'NO_CUSTOMER';
      }
      const truth = await this.provider.snapshot(claim.account.customer_id);
      if (
        truth.customerId !== claim.account.customer_id ||
        truth.sessions.some((s) => s.customerId !== truth.customerId) ||
        truth.subscriptions.some((s) => s.customerId !== truth.customerId)
      )
        throw new Error('PROVIDER_SCOPE_INVALID');
      await this.afterSnapshotFetch?.();
      const applied = await this.system.apply(job, generation, claim.fence, truth);
      if (!applied) await this.queue.finish(job, 'DONE');
      return applied ? 'SYNCED' : 'STALE';
    } catch (error) {
      await this.system.release(job.organization_id!, generation, claim.fence);
      await this.system.retrySync(job, generation);
      void error;
      return 'RETRY';
    } finally {
      clearInterval(heartbeat);
    }
  }
  async runOnce(): Promise<{ claimed: boolean; outcome?: string }> {
    const event = await this.queue.inbox();
    if (event) {
      try {
        const org = await this.queue.map(event);
        if (!org) {
          await this.queue.finishInbox(event, true);
          return { claimed: true, outcome: 'QUARANTINED' };
        }
        return {
          claimed: true,
          outcome: (await this.system.dirty(org, event)) ? 'DIRTY' : 'STALE',
        };
      } catch {
        await this.queue.finishInbox(event, false);
        return { claimed: true, outcome: 'FAILED' };
      }
    }
    const job = await this.queue.job();
    if (!job) return { claimed: false };
    const heartbeat = setInterval(() => {
      void this.queue.heartbeat(job).catch(() => undefined);
    }, 20000);
    heartbeat.unref();
    try {
      if (!job.organization_id) throw new Error('BILLING_SCOPE_INVALID');
      return {
        claimed: true,
        outcome:
          job.kind === 'BILLING_OPERATION' ? await this.operation(job) : await this.sync(job),
      };
    } catch {
      if (job.kind === 'BILLING_SYNC') return { claimed: true, outcome: 'RETRY_AFTER_LEASE' };
      await this.queue.finish(job, job.attempts >= 10 ? 'FAILED' : 'PENDING', 'BILLING_JOB_FAILED');
      return { claimed: true, outcome: 'FAILED' };
    } finally {
      clearInterval(heartbeat);
    }
  }
  async close() {
    await this.queue.close();
    await this.system.close();
    if (this.provider instanceof LocalSimulationProvider) await this.provider.close();
  }
  async replayFailed(org: string) {
    if (!z.uuid().safeParse(org).success) throw new Error('Invalid local replay scope');
    await this.queue.replay(org);
  }
  async replayUnknownEvent(eventId: string) {
    if (!/^evt_sim_[a-f0-9]{32}$/.test(eventId)) throw new Error('Invalid synthetic event scope');
    return this.queue.replayUnknown(eventId);
  }
}
