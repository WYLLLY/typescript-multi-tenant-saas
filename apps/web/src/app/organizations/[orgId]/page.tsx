import { ProtectedAccount } from '../../../components/protected-account';
import { OrganizationOverview } from '../../../components/organizations';

export default async function OrganizationPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <OrganizationOverview organizationId={orgId} />
    </ProtectedAccount>
  );
}
