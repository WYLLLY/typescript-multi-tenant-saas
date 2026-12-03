import { AccountPanel, ProtectedAccount } from '../../components/protected-account';

export default function AccountPage() {
  return (
    <ProtectedAccount>
      <AccountPanel />
    </ProtectedAccount>
  );
}
