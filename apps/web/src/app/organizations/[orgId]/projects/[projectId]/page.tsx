import { ProtectedAccount } from '../../../../../components/protected-account';
import { WorkProjectPage } from '../../../../../components/work-projects';

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ orgId: string; projectId: string }>;
}) {
  const { orgId, projectId } = await params;
  return (
    <ProtectedAccount>
      <WorkProjectPage organizationId={orgId} projectId={projectId} />
    </ProtectedAccount>
  );
}
