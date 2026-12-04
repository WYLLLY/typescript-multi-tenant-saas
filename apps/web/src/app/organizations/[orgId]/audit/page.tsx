import { ProtectedAccount } from '../../../../components/protected-account';
import { AuditLogPage } from '../../../../components/insights-audit';

export default async function Page({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <AuditLogPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
