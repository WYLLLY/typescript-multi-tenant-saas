import { ProtectedAccount } from '../../../../components/protected-account';
import { BillingPage } from '../../../../components/billing-page';

export default async function OrganizationBillingPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <BillingPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
