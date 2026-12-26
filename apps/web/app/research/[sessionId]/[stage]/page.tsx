import { notFound } from "next/navigation";
import { ResearchStageRoute } from "@/components/research-studio/research-stage-route";
import { AppShell } from "@/components/shell/app-shell";
import { GUIDED_RESEARCH_SIX_STEPS, type GuidedResearchVisualStage } from "@/lib/guided-research-six-step";

export const dynamic = "force-dynamic";

export default function ResearchStagePage({ params }: { params: { sessionId: string; stage: string } }) {
  if (!GUIDED_RESEARCH_SIX_STEPS.some((step) => step.id === params.stage)) notFound();
  const stage = params.stage as GuidedResearchVisualStage;
  return (
    <AppShell previewRole={null} fullscreen>
      <ResearchStageRoute sessionId={params.sessionId} stage={stage} />
    </AppShell>
  );
}
