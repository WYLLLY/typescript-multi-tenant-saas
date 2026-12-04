import { HttpException, Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TenantDatabase, type TenantTransaction } from '../database/tenant-database';
import type { AuthenticatedPrincipal as Principal } from '../identity';
import { problem } from '../identity/security';
import { encryptPayload, decryptPayload } from '../jobs/encryption';
import { idempotencyKey, requestHash, resourceId } from '../organizations/rules';
import { organizationStorageConflict } from '../organizations/repository';
import { resolveEntitlements } from '../entitlements/policy';
import { BillingRepository } from './repository';
import { LocalSimulationProvider } from './provider-repository';
import { signSyntheticEvent, WebhookRepository } from './webhook';
import { simulationMode, type Scenario } from './types';
@Injectable()
export class BillingService {
  readonly provider: LocalSimulationProvider;
  readonly inbox: WebhookRepository;
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(BillingRepository) private readonly repository: BillingRepository,
  ) {
    simulationMode();
    if (
      !process.env.SIMULATOR_DATABASE_URL ||
      !process.env.WEBHOOK_DATABASE_URL ||
      !process.env.SIMULATION_WEBHOOK_SECRET
    )
      throw new Error('Missing local billing simulation configuration');
    this.provider = new LocalSimulationProvider(process.env.SIMULATOR_DATABASE_URL);
    this.inbox = new WebhookRepository(process.env.WEBHOOK_DATABASE_URL);
  }
  private async context<T>(
    p: Principal,
    org: string,
    exclusive: boolean,
    owner: boolean,
    fn: (tx: TenantTransaction, role: string) => Promise<T>,
    recent = owner,
  ) {
    resourceId(org);
    try {
      return await this.database.authenticated(p, org, exclusive, async (tx) => {
        const role = await this.repository.owner(tx, org, p.userId);
        if (!role) problem(404, 'NOT_FOUND');
        if (owner) {
          if (role !== 'OWNER') problem(403, 'FORBIDDEN');
          if (
            recent &&
            (!p.reauthenticatedAt || Date.now() - p.reauthenticatedAt.getTime() >= 600000)
          )
            problem(403, 'REAUTH_REQUIRED');
        }
        return fn(tx, role);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const conflict = organizationStorageConflict(error);
      if (conflict) problem(409, conflict);
      throw error;
    }
  }
  state(p: Principal, org: string) {
    return this.context(p, org, false, false, async (tx, role) => {
      const a = await this.repository.account(tx, org);
      return {
        mode: 'SIMULATION' as const,
        ...resolveEntitlements(a, Date.now()),
        status: a.status,
        lastSyncedAt: a.last_synced_at?.toISOString() ?? null,
        cancelAtPeriodEnd: a.cancel_at_period_end,
        periodEnd: a.period_end?.toISOString() ?? null,
        canManage: role === 'OWNER',
        ...(role === 'OWNER' || role === 'ADMIN'
          ? { usage: await this.repository.usage(tx, org) }
          : {}),
        ...(role === 'OWNER' ? { operationId: a.checkout_operation_id } : {}),
      };
    });
  }
  create(p: Principal, org: string, kind: 'CHECKOUT' | 'PORTAL', header: string | undefined) {
    const inputKey = idempotencyKey(header),
      key = createHash('sha256')
        .update(JSON.stringify([org, p.userId, kind, inputKey]))
        .digest('hex'),
      hash = requestHash({ kind });
    return this.context(p, org, true, true, async (tx) => {
      const cached = await this.repository.keyed(tx, org, key);
      if (cached) {
        if (cached.request_hash !== hash) problem(409, 'IDEMPOTENCY_MISMATCH');
        return { operationId: cached.id, state: cached.state };
      }
      const account = await this.repository.account(tx, org);
      if (kind === 'CHECKOUT' && account.checkout_operation_id) {
        const reserved = await this.repository.operation(tx, org, account.checkout_operation_id);
        if (!reserved) problem(409, 'RESERVATION_INVALID');
        return { operationId: reserved.id, state: reserved.state };
      }
      if (kind === 'PORTAL' && !account.customer_id) problem(409, 'CUSTOMER_REQUIRED');
      const id = await this.repository.insert(tx, org, p.userId, kind, key, hash);
      if (kind === 'CHECKOUT') await this.repository.reserve(tx, org, id);
      await this.repository.enqueue(tx, org, encryptPayload({ operationId: id }));
      return { operationId: id, state: 'PENDING' as const };
    });
  }
  operation(p: Principal, org: string, id: string) {
    resourceId(id);
    return this.context(
      p,
      org,
      false,
      true,
      async (tx) => {
        const op = await this.repository.operation(tx, org, id);
        if (!op) problem(404, 'NOT_FOUND');
        let url: string | undefined;
        if (op.encrypted_result) {
          const result = decryptPayload<{ url?: string }>(op.encrypted_result);
          if (result.url) {
            const parsed = new URL(result.url, process.env.PUBLIC_ORIGIN);
            if (
              parsed.origin !== process.env.PUBLIC_ORIGIN ||
              parsed.pathname !== `/organizations/${org}/billing`
            )
              problem(503, 'PROVIDER_TARGET_INVALID');
            url = parsed.toString();
          }
        }
        return {
          operationId: op.id,
          kind: op.kind,
          state: op.state,
          ...(url ? { url } : {}),
          expiresAt: op.expires_at?.toISOString() ?? null,
        };
      },
      false,
    );
  }
  async simulate(
    p: Principal,
    org: string,
    id: string,
    scenario: Scenario,
    header: string | undefined,
  ) {
    simulationMode();
    resourceId(id);
    const key = createHash('sha256')
      .update(JSON.stringify([org, p.userId, id, idempotencyKey(header)]))
      .digest('hex');
    // Authority is freshly established at intent admission, before the provider
    // transaction. Provider state never grants entitlements directly.
    await this.context(p, org, true, true, async (tx) => {
      const op = await this.repository.operation(tx, org, id);
      if (!op || !op.provider_id || !['OPEN', 'COMPLETED'].includes(op.state))
        problem(409, 'SIMULATION_OPERATION_NOT_READY');
    });
    let event;
    try {
      event = await this.provider.action(id, scenario, key);
    } catch {
      problem(409, 'SIMULATION_STATE_CONFLICT');
    }
    const signed = signSyntheticEvent(event, process.env.SIMULATION_WEBHOOK_SECRET!);
    try {
      await this.inbox.ingest(signed.raw, signed.signature, process.env.SIMULATION_WEBHOOK_SECRET!);
    } catch {
      problem(503, 'SIMULATION_EVENT_PENDING_RETRY');
    }
    return { eventId: event.id, state: 'QUEUED' as const };
  }
  async onModuleDestroy() {
    await this.provider.close();
    await this.inbox.close();
  }
}
