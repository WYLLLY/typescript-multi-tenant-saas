import { ProtectedAccount } from '../../../../components/protected-account';
import { DashboardPage } from '../../../../components/insights-dashboard';

export default async function Page({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <DashboardPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
