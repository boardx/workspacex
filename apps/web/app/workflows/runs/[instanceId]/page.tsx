/** WF08 —— 运行面板路由（契约束 workflow-runtime ① UI）。 */
import { AppShell } from "@/components/shell/app-shell";
import { WorkflowNav, WorkflowPage } from "@/components/workflow/workflow-nav";
import { WorkflowRunPanel } from "@/components/workflow/workflow-run-panel";

export default function WorkflowRunPage({ params, searchParams }: {
  params: { instanceId: string };
  searchParams?: { projectId?: string | string[] };
}) {
  const projectId = typeof searchParams?.projectId === "string" ? searchParams.projectId.trim() || null : null;
  return (
    <AppShell previewRole={null} left={<WorkflowNav active="runs" projectId={projectId} />}>
      <WorkflowPage active="runs" projectId={projectId}>
        <WorkflowRunPanel instanceId={decodeURIComponent(params.instanceId)} projectId={projectId} />
      </WorkflowPage>
    </AppShell>
  );
}
