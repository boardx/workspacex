import { AppShell } from "@/components/shell/app-shell";
import { ConsultingIoWorkbench } from "@/components/consulting/consulting-io-workbench";

export default function ConsultingProjectWorkbenchPage({
  params,
}: {
  params: { projectId: string };
}) {
  return (
    <AppShell previewRole={null}>
      <ConsultingIoWorkbench projectId={params.projectId} />
    </AppShell>
  );
}
