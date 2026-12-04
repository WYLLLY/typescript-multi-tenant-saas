import { ProtectedAccount } from '../../../../components/protected-account';
import { WorkTasksPage } from '../../../../components/work-tasks';

export default async function TasksPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <ProtectedAccount>
      <WorkTasksPage organizationId={orgId} />
    </ProtectedAccount>
  );
}
