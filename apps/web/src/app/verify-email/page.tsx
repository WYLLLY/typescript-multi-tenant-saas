import { VerifyEmailPanel } from '../../components/auth-forms';
import { AuthPage } from '../../components/auth-page';

export default function VerifyEmailPage() {
  return (
    <AuthPage
      title="Verify your email"
      description="Confirm that this email address belongs to you."
    >
      <VerifyEmailPanel />
    </AuthPage>
  );
}
