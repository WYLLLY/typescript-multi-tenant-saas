import { ForgotPasswordForm } from '../../components/auth-forms';
import { AuthPage } from '../../components/auth-page';

export default function ForgotPasswordPage() {
  return (
    <AuthPage
      title="Reset your password"
      description="We’ll send instructions if an account matches your email address."
    >
      <ForgotPasswordForm />
    </AuthPage>
  );
}
