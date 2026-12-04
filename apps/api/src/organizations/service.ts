import { HttpException, Inject, Injectable } from '@nestjs/common';
import { TenantDatabase, type TenantTransaction as Tx } from '../database/tenant-database';
import type { AuthenticatedPrincipal as Principal } from '../identity';
import { digest, opaque, problem } from '../identity/security';
import { encryptPayload } from '../jobs/encryption';
import {
  expectedVersion,
  idempotencyKey,
  matchVersion,
  requireAdministrator,
  requireRoleChange,
  requestHash,
  resourceId,
  type Role,
} from './rules';
import type { InvitationInput, OrganizationInput } from './dto';
import { requireCapacity } from '../entitlements/service';
import {
  OrganizationsRepository,
  organizationStorageConflict,
  type OrgRow,
  type TeamRow,
  type InvitationRow,
} from './repository';
const orgDto = (o: OrgRow) => ({
  id: o.id,
  name: o.name,
  slug: o.slug,
  ownerUserId: o.owner_user_id,
  version: o.version,
  role: o.role,
});
const teamDto = (t: TeamRow) => ({
  id: t.id,
  name: t.name,
  archivedAt: t.archived_at,
  version: t.version,
});
const invitationDto = (i: InvitationRow) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  status: i.status,
  expiresAt: i.expires_at,
});
@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(TenantDatabase) readonly database: TenantDatabase,
    @Inject(OrganizationsRepository) private readonly repository: OrganizationsRepository,
  ) {}
  private async context<T>(
    p: Principal,
    org: string | null,
    exclusive: boolean,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    if (org) resourceId(org);
    try {
      return await this.database.authenticated(p, org, exclusive, work);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const conflict = organizationStorageConflict(error);
      if (conflict) problem(409, conflict);
      throw error;
    }
  }
  private async organization(tx: Tx, p: Principal, id: string) {
    const o = await this.repository.findOrganization(tx, id, p.userId);
    if (!o) problem(404, 'NOT_FOUND');
    return o;
  }
  private directory(tx: Tx, org: string) {
    return this.repository.directory(tx, org);
  }
  private async team(tx: Tx, org: string, id: string) {
    resourceId(id);
    const row = await this.repository.findTeam(tx, org, id);
    if (!row) problem(404, 'NOT_FOUND');
    return row;
  }
  private async audit(tx: Tx, p: Principal, org: string, action: string, type: string, id: string) {
    await this.repository.insertAudit(tx, org, p.userId, action, type, id);
  }
  private async replay<T>(
    tx: Tx,
    p: Principal,
    org: string,
    route: string,
    key: string,
    input: unknown,
    create: () => Promise<T>,
  ): Promise<T> {
    const hash = requestHash(input);
    const existing = await this.repository.findIdempotency<T>(tx, org, p.userId, route, key);
    if (existing) {
      if (existing.request_hash !== hash) problem(409, 'IDEMPOTENCY_MISMATCH');
      return existing.result;
    }
    const result = await create();
    await this.repository.saveIdempotency(tx, org, p.userId, route, key, hash, result);
    return result;
  }
  list(p: Principal) {
    return this.context(p, null, false, async (tx) => ({
      items: await this.repository.listOrganizations(tx),
    }));
  }
  create(p: Principal, input: OrganizationInput, keyHeader: string | undefined) {
    const key = idempotencyKey(keyHeader);
    return this.context(p, null, false, async (tx) => {
      const created = await this.repository.createOrganizationOnce(
        tx,
        input.name,
        input.slug,
        key,
        requestHash(input),
      );
      if (created?.error_code)
        problem(created.error_code === 'NOT_FOUND' ? 404 : 409, created.error_code);
      if (!created?.organization_id) problem(409, 'CREATION_FAILED');
      await this.repository.setOrganizationContext(tx, created.organization_id);
      await this.repository.lockOrganizationShared(tx, created.organization_id);
      return orgDto(await this.organization(tx, p, created.organization_id));
    });
  }
  get(p: Principal, org: string) {
    return this.context(p, org, false, async (tx) => orgDto(await this.organization(tx, p, org)));
  }
  update(p: Principal, org: string, name: string, etag: string | undefined) {
    return this.context(p, org, true, async (tx) => {
      const o = await this.organization(tx, p, org);
      requireAdministrator(o.role);
      matchVersion(o.version, expectedVersion(etag));
      await this.repository.renameOrganization(tx, org, name);
      await this.audit(tx, p, org, 'organization.updated', 'organization', org);
      return orgDto(await this.organization(tx, p, org));
    });
  }
  transfer(p: Principal, org: string, userId: string, etag: string | undefined) {
    return this.context(p, org, true, async (tx) => {
      const o = await this.organization(tx, p, org);
      if (o.role !== 'OWNER') problem(403, 'FORBIDDEN');
      if (!p.reauthenticatedAt || Date.now() - p.reauthenticatedAt.getTime() >= 600000)
        problem(403, 'REAUTH_REQUIRED');
      matchVersion(o.version, expectedVersion(etag));
      if (userId === p.userId) problem(409, 'ALREADY_OWNER');
      const target = await this.repository.findMembership(tx, org, userId);
      if (!target) problem(404, 'NOT_FOUND');
      await this.repository.updateTransferMemberships(tx, org, p.userId, userId, 'ADMIN');
      await this.repository.transferOwnerPointer(tx, org, userId);
      await this.audit(tx, p, org, 'organization.ownership_transferred', 'organization', org);
      return orgDto(await this.organization(tx, p, org));
    });
  }
  members(p: Principal, org: string) {
    return this.context(p, org, false, async (tx) => ({
      items: (await this.directory(tx, org)).map((m) => ({
        userId: m.user_id,
        displayName: m.display_name,
        role: m.role,
        version: m.version,
        ...(m.email !== null ? { email: m.email } : {}),
      })),
    }));
  }
  role(
    p: Principal,
    org: string,
    userId: string,
    role: Exclude<Role, 'OWNER'>,
    etag: string | undefined,
  ) {
    return this.context(p, org, true, async (tx) => {
      resourceId(userId);
      const o = await this.organization(tx, p, org);
      const target = (await this.directory(tx, org)).find((m) => m.user_id === userId);
      if (!target) problem(404, 'NOT_FOUND');
      requireRoleChange(o.role, target.role, role);
      matchVersion(target.version, expectedVersion(etag));
      await this.repository.changeMemberRole(tx, org, userId, role);
      await this.audit(tx, p, org, 'membership.role_changed', 'membership', userId);
      return {
        userId,
        displayName: target.display_name,
        role,
        version: target.version + 1,
        ...(target.email !== null ? { email: target.email } : {}),
      };
    });
  }
  private async unassign(tx: Tx, p: Principal, org: string, userId: string, teamId?: string) {
    const changed = await this.repository.unassignMemberTasks(tx, org, userId, teamId);
    for (const task of changed) await this.audit(tx, p, org, 'task.unassigned', 'task', task.id);
  }
  removeMember(p: Principal, org: string, userId: string) {
    return this.context(p, org, true, async (tx) => {
      resourceId(userId);
      const o = await this.organization(tx, p, org);
      const target = (await this.directory(tx, org)).find((m) => m.user_id === userId);
      if (!target) problem(404, 'NOT_FOUND');
      if (target.role === 'OWNER')
        problem(
          userId === p.userId ? 409 : 403,
          userId === p.userId ? 'OWNER_CANNOT_LEAVE' : 'FORBIDDEN',
        );
      if (userId !== p.userId) requireRoleChange(o.role, target.role);
      await this.unassign(tx, p, org, userId);
      await this.repository.removeMemberTeamLinks(tx, org, userId);
      await this.audit(tx, p, org, 'membership.removed', 'membership', userId);
      await this.repository.removeMembership(tx, org, userId);
      return { removed: true };
    });
  }
  teams(p: Principal, org: string) {
    return this.context(p, org, false, async (tx) => ({
      items: (await this.repository.listTeams(tx, org)).map(teamDto),
    }));
  }
  getTeam(p: Principal, org: string, id: string) {
    return this.context(p, org, false, async (tx) => teamDto(await this.team(tx, org, id)));
  }
  createTeam(p: Principal, org: string, name: string, keyHeader: string | undefined) {
    const key = idempotencyKey(keyHeader);
    return this.context(p, org, true, async (tx) => {
      requireAdministrator((await this.organization(tx, p, org)).role);
      return this.replay(tx, p, org, 'teams.create', key, { name }, async () => {
        const activeTeams = await this.repository.countActiveTeams(tx, org);
        await requireCapacity(tx, org, 'teams', activeTeams);
        const row = await this.repository.insertTeam(tx, org, name);
        await this.audit(tx, p, org, 'team.created', 'team', row.id);
        return teamDto(row);
      });
    });
  }
  updateTeam(p: Principal, org: string, id: string, name: string, etag: string | undefined) {
    return this.context(p, org, true, async (tx) => {
      requireAdministrator((await this.organization(tx, p, org)).role);
      const team = await this.team(tx, org, id);
      matchVersion(team.version, expectedVersion(etag));
      if (team.archived_at) problem(409, 'TEAM_ARCHIVED');
      await this.repository.renameTeam(tx, org, id, name);
      await this.audit(tx, p, org, 'team.updated', 'team', id);
      return teamDto(await this.team(tx, org, id));
    });
  }
  lifecycle(p: Principal, org: string, id: string, restore: boolean, etag: string | undefined) {
    return this.context(p, org, true, async (tx) => {
      requireAdministrator((await this.organization(tx, p, org)).role);
      const team = await this.team(tx, org, id);
      matchVersion(team.version, expectedVersion(etag));
      if ((restore && !team.archived_at) || (!restore && team.archived_at)) return teamDto(team);
      if (restore) {
        const activeTeams = await this.repository.countActiveTeams(tx, org);
        await requireCapacity(tx, org, 'teams', activeTeams);
      }
      if (restore) await this.repository.restoreTeam(tx, org, id);
      else {
        await this.repository.archiveTeam(tx, org, id);
        const projects = await this.repository.archiveActiveTeamProjects(tx, org, id);
        for (const project of projects)
          await this.audit(tx, p, org, 'project.archived', 'project', project.id);
      }
      await this.audit(tx, p, org, restore ? 'team.restored' : 'team.archived', 'team', id);
      return teamDto(await this.team(tx, org, id));
    });
  }
  teamMembers(p: Principal, org: string, id: string) {
    return this.context(p, org, false, async (tx) => {
      await this.team(tx, org, id);
      const links = await this.repository.teamMemberLinks(tx, org, id);
      const ids = new Set(links.map((x) => x.user_id));
      return {
        items: (await this.directory(tx, org))
          .filter((m) => ids.has(m.user_id))
          .map((m) => ({ userId: m.user_id, displayName: m.display_name })),
      };
    });
  }
  addTeamMember(p: Principal, org: string, id: string, userId: string) {
    return this.context(p, org, true, async (tx) => {
      requireAdministrator((await this.organization(tx, p, org)).role);
      const team = await this.team(tx, org, id);
      if (team.archived_at) problem(409, 'TEAM_ARCHIVED');
      const target = (await this.directory(tx, org)).find((m) => m.user_id === userId);
      if (!target) problem(404, 'NOT_FOUND');
      const changed = await this.repository.insertTeamMember(tx, org, id, userId);
      if (changed) await this.audit(tx, p, org, 'team.member_added', 'team', id);
      return { userId, displayName: target.display_name };
    });
  }
  removeTeamMember(p: Principal, org: string, id: string, userId: string) {
    return this.context(p, org, true, async (tx) => {
      resourceId(userId);
      requireAdministrator((await this.organization(tx, p, org)).role);
      await this.team(tx, org, id);
      const link = await this.repository.findTeamMember(tx, org, id, userId);
      if (!link) problem(404, 'NOT_FOUND');
      await this.unassign(tx, p, org, userId, id);
      await this.repository.removeTeamMember(tx, org, id, userId);
      await this.audit(tx, p, org, 'team.member_removed', 'team', id);
      return { removed: true };
    });
  }
  invitations(p: Principal, org: string) {
    return this.context(p, org, false, async (tx) => {
      requireAdministrator((await this.organization(tx, p, org)).role);
      return {
        items: (await this.repository.listInvitations(tx, org)).map(invitationDto),
      };
    });
  }
  invite(p: Principal, org: string, input: InvitationInput, keyHeader: string | undefined) {
    const key = idempotencyKey(keyHeader);
    return this.context(p, org, true, async (tx) => {
      const o = await this.organization(tx, p, org);
      requireAdministrator(o.role);
      if (input.role === 'ADMIN' && o.role !== 'OWNER') problem(403, 'FORBIDDEN');
      return this.replay(tx, p, org, 'invitations.create', key, input, async () => {
        if ((await this.directory(tx, org)).some((m) => m.email === input.email))
          problem(409, 'ALREADY_MEMBER');
        const expired = await this.repository.expirePendingInvitations(tx, org);
        for (const old of expired)
          await this.audit(tx, p, org, 'invitation.expired', 'invitation', old.id);
        const reservedSeats = await this.repository.countReservedMemberSeats(tx, org);
        await requireCapacity(tx, org, 'members', reservedSeats);
        const token = opaque(),
          expiresAt = new Date(Date.now() + 7 * 86400000);
        const row = await this.repository.insertInvitation(tx, {
          organizationId: org,
          email: input.email,
          role: input.role,
          tokenHash: digest(token),
          expiresAt,
          inviterId: p.userId,
        });
        const payload = encryptPayload({
          to: input.email,
          subject: 'Organization invitation',
          text: `${process.env.PUBLIC_ORIGIN}/invitations/accept#token=${token}`,
          expiresAt: expiresAt.toISOString(),
        });
        await this.repository.insertEmailJob(tx, org, payload);
        await this.audit(tx, p, org, 'invitation.created', 'invitation', row.id);
        return invitationDto(row);
      });
    });
  }
  revokeInvitation(p: Principal, org: string, id: string) {
    return this.context(p, org, true, async (tx) => {
      resourceId(id);
      const o = await this.organization(tx, p, org);
      requireAdministrator(o.role);
      const invite = await this.repository.findInvitation(tx, org, id);
      if (!invite) problem(404, 'NOT_FOUND');
      if (invite.role === 'ADMIN' && o.role !== 'OWNER') problem(403, 'FORBIDDEN');
      if (invite.status !== 'PENDING' || invite.expires_at.getTime() <= Date.now())
        problem(409, 'INVITATION_NOT_PENDING');
      await this.repository.revokeInvitation(tx, org, id);
      await this.audit(tx, p, org, 'invitation.revoked', 'invitation', id);
      return { revoked: true };
    });
  }
  accept(p: Principal, token: string) {
    return this.context(p, null, false, async (tx) => {
      const result = await this.repository.acceptInvitation(tx, digest(token));
      if (result?.error_code)
        problem(result.error_code === 'MEMBER_QUOTA' ? 409 : 400, result.error_code);
      if (!result?.organization_id) problem(400, 'INVITATION_INVALID');
      await this.repository.setOrganizationContext(tx, result.organization_id);
      // Final usage-time check: expiry during helper work rolls back both consumption and membership.
      const consumed = await this.repository.isConsumedInvitationValid(
        tx,
        result.organization_id,
        digest(token),
        p.email,
      );
      if (!consumed) problem(400, 'INVITATION_INVALID');
      const reservedSeats = await this.repository.countReservedMemberSeats(
        tx,
        result.organization_id,
      );
      await requireCapacity(tx, result.organization_id, 'members', reservedSeats, 0);
      return { organizationId: result.organization_id };
    });
  }
}
