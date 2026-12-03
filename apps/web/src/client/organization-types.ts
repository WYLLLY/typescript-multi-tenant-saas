export type OrganizationRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
}
export interface Organization extends OrganizationSummary {
  ownerUserId: string;
  version: number;
}
export interface Member {
  userId: string;
  displayName: string;
  role: OrganizationRole;
  version: number;
  email?: string;
}
export interface Invitation {
  id: string;
  email: string;
  role: Exclude<OrganizationRole, 'OWNER'>;
  status: string;
  expiresAt: string;
}
export interface Team {
  id: string;
  name: string;
  archivedAt: string | null;
  version: number;
}
export interface TeamMember {
  userId: string;
  displayName: string;
}
