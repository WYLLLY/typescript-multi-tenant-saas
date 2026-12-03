import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantTransaction as Tx } from '../database/tenant-database';
import type { Role } from './rules';

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  owner_user_id: string;
  version: number;
  role: Role;
}
export interface TeamRow {
  id: string;
  name: string;
  archived_at: Date | null;
  version: number;
}
export interface MemberRow {
  user_id: string;
  display_name: string;
  email: string | null;
  role: Role;
  version: number;
}
export interface InvitationRow {
  id: string;
  email: string;
  role: Exclude<Role, 'OWNER'>;
  status: string;
  expires_at: Date;
}
interface HelperResult {
  organization_id: string | null;
  error_code: string | null;
}
interface InvitationInsert {
  organizationId: string;
  email: string;
  role: Exclude<Role, 'OWNER'>;
  tokenHash: string;
  expiresAt: Date;
  inviterId: string;
}

/** Interpret driver metadata without exposing SQL text or adapter error messages. */
export function organizationStorageConflict(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return;
  const driver = error.meta?.driverAdapterError as
    { cause?: { kind?: string; originalCode?: string; code?: string } } | undefined;
  const code = String(
    error.meta?.code === 'N/A'
      ? (driver?.cause?.originalCode ?? driver?.cause?.code ?? '')
      : (error.meta?.code ?? driver?.cause?.originalCode ?? ''),
  );
  if (
    error.code === 'P2002' ||
    code === '23505' ||
    driver?.cause?.kind === 'UniqueConstraintViolation'
  )
    return 'ALREADY_EXISTS';
  if (code === '23503' || driver?.cause?.kind === 'ForeignKeyConstraintViolation')
    return 'DEPENDENCY_CONFLICT';
  if (['55P03', '40P01', '40001'].includes(code)) return 'CONCURRENT_CHANGE';
}

/** No client or transaction ownership: every operation uses its caller's authenticated transaction. */
@Injectable()
export class OrganizationsRepository {
  listOrganizations(tx: Tx) {
    return tx.$queryRaw<
      { id: string; name: string; slug: string; role: Role }[]
    >`SELECT * FROM public.my_organizations()`;
  }
  async findOrganization(tx: Tx, organizationId: string, actorId: string) {
    const [row] = await tx.$queryRaw<
      OrgRow[]
    >`SELECT o.*,CASE WHEN o.owner_user_id=${actorId}::uuid THEN 'OWNER' ELSE m.role END AS role FROM organizations o JOIN memberships m ON m.organization_id=o.id AND m.user_id=${actorId}::uuid WHERE o.id=${organizationId}::uuid`;
    return row;
  }
  directory(tx: Tx, organizationId: string) {
    return tx.$queryRaw<
      MemberRow[]
    >`SELECT * FROM public.organization_directory(${organizationId}::uuid)`;
  }
  async createOrganizationOnce(tx: Tx, name: string, slug: string, key: string, bodyHash: string) {
    const [result] = await tx.$queryRaw<
      HelperResult[]
    >`SELECT * FROM public.create_organization_once(${name},${slug},${key},${bodyHash})`;
    return result;
  }
  async setOrganizationContext(tx: Tx, organizationId: string) {
    await tx.$queryRaw`SELECT set_config('app.organization_id',${organizationId},true)`;
  }
  async lockOrganizationShared(tx: Tx, organizationId: string) {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId}::uuid FOR SHARE`;
  }
  renameOrganization(tx: Tx, organizationId: string, name: string) {
    return tx.$executeRaw`UPDATE organizations SET name=${name},version=version+1 WHERE id=${organizationId}::uuid`;
  }
  async findMembership(tx: Tx, organizationId: string, userId: string) {
    const [row] = await tx.$queryRaw<
      { user_id: string }[]
    >`SELECT user_id FROM memberships WHERE organization_id=${organizationId}::uuid AND user_id=${userId}::uuid`;
    return row;
  }
  updateTransferMemberships(
    tx: Tx,
    organizationId: string,
    formerOwnerId: string,
    nextOwnerId: string,
    role: Exclude<Role, 'OWNER'>,
  ) {
    return tx.$executeRaw`UPDATE memberships SET role=${role},version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND user_id IN (${formerOwnerId}::uuid,${nextOwnerId}::uuid)`;
  }
  transferOwnerPointer(tx: Tx, organizationId: string, userId: string) {
    return tx.$executeRaw`UPDATE organizations SET owner_user_id=${userId}::uuid,version=version+1 WHERE id=${organizationId}::uuid`;
  }
  changeMemberRole(tx: Tx, organizationId: string, userId: string, role: Exclude<Role, 'OWNER'>) {
    return tx.$executeRaw`UPDATE memberships SET role=${role},version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND user_id=${userId}::uuid`;
  }
  unassignMemberTasks(tx: Tx, organizationId: string, userId: string, teamId?: string) {
    return teamId
      ? tx.$queryRaw<
          { id: string }[]
        >`UPDATE tasks SET assignee_user_id=NULL,version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND team_id=${teamId}::uuid AND assignee_user_id=${userId}::uuid RETURNING id`
      : tx.$queryRaw<
          { id: string }[]
        >`UPDATE tasks SET assignee_user_id=NULL,version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND assignee_user_id=${userId}::uuid RETURNING id`;
  }
  removeMemberTeamLinks(tx: Tx, organizationId: string, userId: string) {
    return tx.$executeRaw`DELETE FROM team_members WHERE organization_id=${organizationId}::uuid AND user_id=${userId}::uuid`;
  }
  removeMembership(tx: Tx, organizationId: string, userId: string) {
    return tx.$executeRaw`DELETE FROM memberships WHERE organization_id=${organizationId}::uuid AND user_id=${userId}::uuid`;
  }
  listTeams(tx: Tx, organizationId: string) {
    return tx.$queryRaw<
      TeamRow[]
    >`SELECT id,name,archived_at,version FROM teams WHERE organization_id=${organizationId}::uuid ORDER BY created_at,id`;
  }
  async findTeam(tx: Tx, organizationId: string, teamId: string) {
    const [row] = await tx.$queryRaw<
      TeamRow[]
    >`SELECT id,name,archived_at,version FROM teams WHERE organization_id=${organizationId}::uuid AND id=${teamId}::uuid`;
    return row;
  }
  async countActiveTeams(tx: Tx, organizationId: string) {
    const [row] = await tx.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::integer AS n FROM teams WHERE organization_id=${organizationId}::uuid AND archived_at IS NULL`;
    return row!.n;
  }
  async insertTeam(tx: Tx, organizationId: string, name: string) {
    const [row] = await tx.$queryRaw<
      TeamRow[]
    >`INSERT INTO teams(organization_id,name) VALUES(${organizationId}::uuid,${name}) RETURNING id,name,archived_at,version`;
    return row!;
  }
  renameTeam(tx: Tx, organizationId: string, teamId: string, name: string) {
    return tx.$executeRaw`UPDATE teams SET name=${name},version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND id=${teamId}::uuid`;
  }
  restoreTeam(tx: Tx, organizationId: string, teamId: string) {
    return tx.$executeRaw`UPDATE teams SET archived_at=NULL,version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND id=${teamId}::uuid`;
  }
  archiveTeam(tx: Tx, organizationId: string, teamId: string) {
    return tx.$executeRaw`UPDATE teams SET archived_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND id=${teamId}::uuid`;
  }
  archiveActiveTeamProjects(tx: Tx, organizationId: string, teamId: string) {
    return tx.$queryRaw<
      { id: string }[]
    >`UPDATE projects SET archived_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE organization_id=${organizationId}::uuid AND team_id=${teamId}::uuid AND archived_at IS NULL RETURNING id`;
  }
  teamMemberLinks(tx: Tx, organizationId: string, teamId: string) {
    return tx.$queryRaw<
      { user_id: string }[]
    >`SELECT user_id FROM team_members WHERE organization_id=${organizationId}::uuid AND team_id=${teamId}::uuid`;
  }
  async findTeamMember(tx: Tx, organizationId: string, teamId: string, userId: string) {
    const [row] = await tx.$queryRaw<
      { user_id: string }[]
    >`SELECT user_id FROM team_members WHERE organization_id=${organizationId}::uuid AND team_id=${teamId}::uuid AND user_id=${userId}::uuid`;
    return row;
  }
  insertTeamMember(tx: Tx, organizationId: string, teamId: string, userId: string) {
    return tx.$executeRaw`INSERT INTO team_members(organization_id,team_id,user_id) VALUES(${organizationId}::uuid,${teamId}::uuid,${userId}::uuid) ON CONFLICT DO NOTHING`;
  }
  removeTeamMember(tx: Tx, organizationId: string, teamId: string, userId: string) {
    return tx.$executeRaw`DELETE FROM team_members WHERE organization_id=${organizationId}::uuid AND team_id=${teamId}::uuid AND user_id=${userId}::uuid`;
  }
  listInvitations(tx: Tx, organizationId: string) {
    return tx.$queryRaw<
      InvitationRow[]
    >`SELECT id,email,role,CASE WHEN status='PENDING' AND expires_at<=clock_timestamp() THEN 'EXPIRED' ELSE status END AS status,expires_at FROM invitations WHERE organization_id=${organizationId}::uuid ORDER BY created_at,id`;
  }
  expirePendingInvitations(tx: Tx, organizationId: string) {
    return tx.$queryRaw<
      { id: string }[]
    >`UPDATE invitations SET status='EXPIRED' WHERE organization_id=${organizationId}::uuid AND status='PENDING' AND expires_at<=clock_timestamp() RETURNING id`;
  }
  async countReservedMemberSeats(tx: Tx, organizationId: string) {
    const [row] = await tx.$queryRaw<
      { n: number }[]
    >`SELECT ((SELECT count(*) FROM memberships WHERE organization_id=${organizationId}::uuid)+(SELECT count(*) FROM invitations WHERE organization_id=${organizationId}::uuid AND status='PENDING' AND expires_at>clock_timestamp()))::integer AS n`;
    return row!.n;
  }
  async insertInvitation(tx: Tx, input: InvitationInsert) {
    const [row] = await tx.$queryRaw<
      InvitationRow[]
    >`INSERT INTO invitations(organization_id,email,role,token_hash,expires_at,inviter_id) VALUES(${input.organizationId}::uuid,${input.email},${input.role},${input.tokenHash},${input.expiresAt},${input.inviterId}::uuid) RETURNING id,email,role,status,expires_at`;
    return row!;
  }
  insertEmailJob(tx: Tx, organizationId: string, encryptedPayload: string) {
    return tx.$executeRaw`INSERT INTO outbox_jobs(organization_id,kind,encrypted_payload) VALUES(${organizationId}::uuid,'EMAIL',${encryptedPayload})`;
  }
  async findInvitation(tx: Tx, organizationId: string, invitationId: string) {
    const [row] = await tx.$queryRaw<
      InvitationRow[]
    >`SELECT id,email,role,status,expires_at FROM invitations WHERE organization_id=${organizationId}::uuid AND id=${invitationId}::uuid`;
    return row;
  }
  revokeInvitation(tx: Tx, organizationId: string, invitationId: string) {
    return tx.$executeRaw`UPDATE invitations SET status='REVOKED' WHERE organization_id=${organizationId}::uuid AND id=${invitationId}::uuid`;
  }
  async acceptInvitation(tx: Tx, tokenHash: string) {
    const [result] = await tx.$queryRaw<
      HelperResult[]
    >`SELECT * FROM public.accept_invitation(${tokenHash})`;
    return result;
  }
  async isConsumedInvitationValid(
    tx: Tx,
    organizationId: string,
    tokenHash: string,
    email: string,
  ) {
    const [row] = await tx.$queryRaw<
      { valid: boolean }[]
    >`SELECT EXISTS(SELECT 1 FROM invitations WHERE organization_id=${organizationId}::uuid AND token_hash=${tokenHash} AND email=${email} AND status='ACCEPTED' AND expires_at>clock_timestamp()) AS valid`;
    return row?.valid === true;
  }
  async findIdempotency<T>(
    tx: Tx,
    organizationId: string,
    actorId: string,
    route: string,
    key: string,
  ) {
    const [row] = await tx.$queryRaw<
      { request_hash: string; result: T }[]
    >`SELECT request_hash,result FROM idempotency_records WHERE organization_id=${organizationId}::uuid AND actor_id=${actorId}::uuid AND route=${route} AND key=${key} AND expires_at>clock_timestamp()`;
    return row;
  }
  saveIdempotency(
    tx: Tx,
    organizationId: string,
    actorId: string,
    route: string,
    key: string,
    bodyHash: string,
    result: unknown,
  ) {
    const json = JSON.stringify(result);
    return tx.$executeRaw`INSERT INTO idempotency_records(organization_id,actor_id,route,key,request_hash,result,expires_at) VALUES(${organizationId}::uuid,${actorId}::uuid,${route},${key},${bodyHash},${json}::jsonb,clock_timestamp()+interval '24 hours') ON CONFLICT(organization_id,actor_id,route,key) DO UPDATE SET request_hash=excluded.request_hash,result=excluded.result,expires_at=excluded.expires_at`;
  }
  insertAudit(
    tx: Tx,
    organizationId: string,
    actorId: string,
    action: string,
    resourceType: string,
    resourceId: string,
  ) {
    return tx.$executeRaw`INSERT INTO audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id) VALUES(${organizationId}::uuid,'USER',${actorId}::uuid,${action},${resourceType},${resourceId}::uuid)`;
  }
}
