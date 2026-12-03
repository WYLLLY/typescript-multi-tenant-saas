import { ProtectedAccount } from '../../components/protected-account';
import { OrganizationsPage } from '../../components/organizations';

export default function OrganizationsIndexPage() {
  return (
    <ProtectedAccount>
      <OrganizationsPage />
    </ProtectedAccount>
  );
}
