import { ProtectedAccount } from '../../../../../components/protected-account';
import { OrganizationTeamPage } from '../../../../../components/organization-team';

export default async function TeamPage({
  params,
}: {
  params: Promise<{ orgId: string; teamId: string }>;
}) {
  const { orgId, teamId } = await params;
  return (
    <ProtectedAccount>
      <OrganizationTeamPage organizationId={orgId} teamId={teamId} />
    </ProtectedAccount>
  );
}
