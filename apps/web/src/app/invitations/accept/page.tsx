import { AuthPage } from '../../../components/auth-page';
import { AcceptInvitationPanel } from '../../../components/accept-invitation';

export default function AcceptInvitationPage() {
  return (
    <AuthPage
      title="Join an organization"
      description="Review the invitation and explicitly confirm when you are ready."
    >
      <AcceptInvitationPanel />
    </AuthPage>
  );
}
