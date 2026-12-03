import { RegisterForm } from '../../components/auth-forms';
import { AuthPage } from '../../components/auth-page';

export default function RegisterPage() {
  return (
    <AuthPage
      title="Create your account"
      description="Start with your identity. We’ll send an email to verify your address."
    >
      <RegisterForm />
    </AuthPage>
  );
}
