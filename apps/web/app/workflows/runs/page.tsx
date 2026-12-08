import { I18nText } from "@/lib/i18n/text";
/** WF08 —— 「我的运行」列表路由。 */
import { AppShell } from "@/components/shell/app-shell";
import { WorkflowNav, WorkflowPage } from "@/components/workflow/workflow-nav";
import { WorkflowRunList } from "@/components/workflow/workflow-lists";

export default function WorkflowMyRunsPage({ searchParams }: { searchParams?: { projectId?: string | string[] } }) {
  const projectId = typeof searchParams?.projectId === "string" ? searchParams.projectId.trim() || null : null;
  return (
    <AppShell previewRole={null} left={<WorkflowNav active="runs" projectId={projectId} />}>
      <WorkflowPage active="runs" projectId={projectId} title={<I18nText message="workflows.runsHeading" />}>
        <WorkflowRunList key={projectId ?? "personal"} projectId={projectId} />
      </WorkflowPage>
    </AppShell>
  );
}
