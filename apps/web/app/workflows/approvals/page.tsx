/** WF08 —— 「待我审批」列表路由。 */
import { AppShell } from "@/components/shell/app-shell";
import { WorkflowNav, WorkflowPage } from "@/components/workflow/workflow-nav";
import { WorkflowApprovalList, WorkflowDecidedApprovalList } from "@/components/workflow/workflow-lists";

export default function WorkflowApprovalsPage({ searchParams }: { searchParams?: { projectId?: string | string[] } }) {
  const projectId = typeof searchParams?.projectId === "string" ? searchParams.projectId.trim() || null : null;
  return (
    <AppShell previewRole={null} left={<WorkflowNav active="approvals" projectId={projectId} />}>
      <WorkflowPage active="approvals" projectId={projectId} title="待我审批">
        <WorkflowApprovalList key={projectId ?? "personal"} projectId={projectId} />
        <section aria-labelledby="workflow-decided-heading" className="mt-8 space-y-2">
          <h2 id="workflow-decided-heading" className="text-13 font-semibold">已处理</h2>
          <WorkflowDecidedApprovalList key={projectId ?? "personal"} projectId={projectId} />
        </section>
      </WorkflowPage>
    </AppShell>
  );
}
