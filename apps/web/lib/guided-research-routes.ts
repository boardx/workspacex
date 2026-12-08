import { canonicalResearchStage, type GuidedResearchVisualStage } from "./guided-research-six-step";

export function researchStageHref(sessionId: string, stage: GuidedResearchVisualStage): string {
  const href = `/research/${encodeURIComponent(sessionId)}/${stage}`;
  return href;
}

export function guidedResearchRoute(sessionId: string, stage: GuidedResearchVisualStage): string {
  return researchStageHref(sessionId, canonicalResearchStage(stage));
}

export const RESEARCH_STAGE_NODES = {
  import: "brief", topic: "directions", plan: "outline", research: "research",
  chapters: "report", report: "report",
} as const;
