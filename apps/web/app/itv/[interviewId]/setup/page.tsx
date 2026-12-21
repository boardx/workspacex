import { AppShell } from "@/components/shell/app-shell";
import { DigitalInterviewSetup } from "@/components/itv/digital-interview-setup";

export default function Page({
  params,
  searchParams,
}: {
  params: { interviewId: string };
  searchParams?: { step?: string };
}) {
  return (
    <AppShell previewRole={null} fullscreen>
      <DigitalInterviewSetup
        interviewId={params.interviewId}
        canonicalNewInterview
        requestedStep={searchParams?.step}
      />
    </AppShell>
  );
}
