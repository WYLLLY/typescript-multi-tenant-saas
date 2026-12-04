import { ProtectedAccount } from '../../../../components/protected-account';
import { WorkProjectsPage } from '../../../../components/work-projects';

export default async function ProjectsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <WorkProjectsPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
