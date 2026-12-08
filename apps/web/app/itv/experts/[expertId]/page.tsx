import { AppShell } from "@/components/shell/app-shell";
import { DigitalExpertDetail } from "@/components/itv/digital-expert-detail";

export default function Page({ params, searchParams }: { params: { expertId: string }; searchParams: { projectId?: string } }) {
  return (
    <AppShell previewRole={null}>
      <DigitalExpertDetail expertId={decodeURIComponent(params.expertId)} projectId={searchParams.projectId} />
    </AppShell>
  );
}
