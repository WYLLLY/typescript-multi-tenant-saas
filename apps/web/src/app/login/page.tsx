import { LoginForm } from '../../components/auth-forms';
import { AuthPage } from '../../components/auth-page';

export default function LoginPage() {
  return (
    <AuthPage
      title="Sign in"
      description="Welcome back. Enter your details to continue to your workspace."
    >
      <LoginForm />
    </AuthPage>
  );
}
