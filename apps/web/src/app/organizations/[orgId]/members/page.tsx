import { ProtectedAccount } from '../../../../components/protected-account';
import { OrganizationMembersPage } from '../../../../components/organization-members';

export default async function MembersPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <OrganizationMembersPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
