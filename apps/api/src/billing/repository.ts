import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TenantTransaction as Tx } from '../database/tenant-database';
import type { EntitlementSnapshot } from '../entitlements/policy';
import type { OperationKind, OperationState } from './types';
export interface BillingAccount extends EntitlementSnapshot {
  organization_id: string;
  subscription_id: string | null;
  checkout_operation_id: string | null;
  sync_generation: number;
  lease_fence: number;
  lease_until: Date | null;
  plan: string;
}
export interface BillingOperation {
  id: string;
  organization_id: string;
  actor_id: string;
  kind: OperationKind;
  state: OperationState;
  idempotency_key: string;
  request_hash: string;
  provider_id: string | null;
  encrypted_result: string | null;
  expires_at: Date | null;
  created_at: Date;
}
@Injectable()
export class BillingRepository {
  async owner(tx: Tx, org: string, user: string) {
    const [row] = await tx.$queryRaw<
      { role: string }[]
    >`SELECT CASE WHEN o.owner_user_id=${user}::uuid THEN 'OWNER' ELSE m.role END AS role FROM organizations o JOIN memberships m ON m.organization_id=o.id AND m.user_id=${user}::uuid WHERE o.id=${org}::uuid`;
    return row?.role;
  }
  async account(tx: Tx, org: string) {
    const [row] = await tx.$queryRaw<
      BillingAccount[]
    >`SELECT * FROM billing_accounts WHERE organization_id=${org}::uuid`;
    return row!;
  }
  async usage(tx: Tx, org: string) {
    const [row] = await tx.$queryRaw<
      { members: number; teams: number; projects: number }[]
    >`SELECT ((SELECT count(*) FROM memberships WHERE organization_id=${org}::uuid)+(SELECT count(*) FROM invitations WHERE organization_id=${org}::uuid AND status='PENDING' AND expires_at>clock_timestamp()))::integer AS members,(SELECT count(*)::integer FROM teams WHERE organization_id=${org}::uuid AND archived_at IS NULL) AS teams,(SELECT count(*)::integer FROM projects WHERE organization_id=${org}::uuid AND archived_at IS NULL) AS projects`;
    return row!;
  }
  async operation(tx: Tx, org: string, id: string) {
    const [row] = await tx.$queryRaw<
      BillingOperation[]
    >`SELECT * FROM billing_operations WHERE organization_id=${org}::uuid AND id=${id}::uuid`;
    return row;
  }
  async keyed(tx: Tx, org: string, key: string) {
    const [row] = await tx.$queryRaw<
      BillingOperation[]
    >`SELECT * FROM billing_operations WHERE organization_id=${org}::uuid AND idempotency_key=${key}`;
    return row;
  }
  async insert(tx: Tx, org: string, user: string, kind: OperationKind, key: string, hash: string) {
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO billing_operations(id,organization_id,actor_id,kind,state,idempotency_key,request_hash) VALUES(${id}::uuid,${org}::uuid,${user}::uuid,${kind},'PENDING',${key},${hash})`;
    return id;
  }
  async reserve(tx: Tx, org: string, id: string) {
    await tx.$executeRaw`UPDATE billing_accounts SET checkout_operation_id=${id}::uuid WHERE organization_id=${org}::uuid`;
  }
  async enqueue(tx: Tx, org: string, payload: string) {
    await tx.$executeRaw`INSERT INTO outbox_jobs(organization_id,queue_name,kind,encrypted_payload) VALUES(${org}::uuid,'billing','BILLING_OPERATION',${payload})`;
  }
}
