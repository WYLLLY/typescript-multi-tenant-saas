import { ProtectedAccount } from '../../../../../components/protected-account';
import { WorkTaskPage } from '../../../../../components/work-task-detail';

export default async function TaskPage({
  params,
}: {
  params: Promise<{ orgId: string; taskId: string }>;
}) {
  const { orgId, taskId } = await params;
  return (
    <ProtectedAccount>
      <WorkTaskPage organizationId={orgId} taskId={taskId} />
    </ProtectedAccount>
  );
}
