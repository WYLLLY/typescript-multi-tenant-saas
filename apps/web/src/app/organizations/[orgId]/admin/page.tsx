import { ProtectedAccount } from '../../../../components/protected-account';
import { AdminDashboardPage } from '../../../../components/insights-dashboard';

export default async function Page({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <AdminDashboardPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
