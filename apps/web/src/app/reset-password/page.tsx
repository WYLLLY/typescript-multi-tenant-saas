import { ResetPasswordForm } from '../../components/auth-forms';
import { AuthPage } from '../../components/auth-page';

export default function ResetPasswordPage() {
  return (
    <AuthPage
      title="Choose a new password"
      description="Use the reset link from your email to secure your account."
    >
      <ResetPasswordForm />
    </AuthPage>
  );
}
