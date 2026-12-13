/**
 * Project Hub B3-T1 (#4495) `collectProjectEvidence` -- unified entry point for collectors (five since #4615: + whiteboard notes).
 *
 * For resources linked to a project (three types in `project_resource_links` + `interview_sessions.project_id`),
 * writes survey responses / interview segments / personal transcript segments / deep-research sources as evidence
 * units (`ProjectEvidencePort.upsert`, idempotent).
 *
 * This slice does not expose an HTTP route -- collection is a write-path side effect, not a UI-initiated operation;
 * adding an endpoint requires signing it off in the contract bundle first. Two callers:
 *   · `linkProjectResource` collects the newly linked kind right after linking (+ interviews, which have no link action);
 *   · B3-T2's ingestion use case calls it with `kinds` per `project_ai_settings.allowed_sources` before `listForIngestion`.
 * The collector does not authorize: `decision` is supplied by the caller (`read.published` on the project) as the
 * credential to disclose source content.
 *
 * Chat message evidence is not handled here: it is backfilled synchronously when the extractor writes anchors (`collect-evidence/chat.ts`).
 */
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { OrgId } from "../../domain/org-id";
import { collectInterviewEvidence } from "./collect-evidence/interview";
import { collectResearchEvidence } from "./collect-evidence/research";
import { collectSurveyEvidence } from "./collect-evidence/survey";
import { sumResults, type CollectorDeps, type CollectResult } from "./collect-evidence/shared";
import { collectTranscriptEvidence } from "./collect-evidence/transcript";
import { collectWhiteboardEvidence } from "./collect-evidence/whiteboard";
import type { ProjectEvidenceSourceKind } from "./project-evidence-ports";
import type { ProjectLinkableResourceKind } from "./project-resource-ports";

/**
 * The five kinds collectible via this entry point (`chat_message` is backfilled by the extractor; `attachment` is not collected in this slice).
 * #4615: + `whiteboard_note` (sticky notes / text blocks inside a whiteboard linked to the project).
 */
export type CollectableEvidenceKind = Extract<
  ProjectEvidenceSourceKind,
  "survey_response" | "interview_segment" | "transcript_segment" | "research_source" | "whiteboard_note"
>;

export const COLLECTABLE_EVIDENCE_KINDS: readonly CollectableEvidenceKind[] = [
  "survey_response",
  "interview_segment",
  "transcript_segment",
  "research_source",
  "whiteboard_note",
];

/**
 * Linkable resource kind -> evidence source kind it produces. `null` = v1 links only without collecting evidence
 * (design: PROP-PROJECT-WORKSPACE-001 §3.2 "design content into evidence deferred to v2").
 */
export const LINKABLE_KIND_TO_EVIDENCE: Record<ProjectLinkableResourceKind, CollectableEvidenceKind | null> = {
  survey: "survey_response",
  guided_research: "research_source",
  personal_transcription: "transcript_segment",
  interview: "interview_segment",
  whiteboard: "whiteboard_note",
  design: null,
};

export interface CollectProjectEvidenceInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly decision: PermissionDecision;
  /** Default = all collectible kinds. */
  readonly kinds?: readonly CollectableEvidenceKind[];
}

const COLLECTORS: Record<CollectableEvidenceKind, (deps: CollectorDeps, input: Omit<CollectProjectEvidenceInput, "kinds">) => Promise<CollectResult>> = {
  survey_response: collectSurveyEvidence,
  interview_segment: collectInterviewEvidence,
  transcript_segment: collectTranscriptEvidence,
  research_source: collectResearchEvidence,
  whiteboard_note: collectWhiteboardEvidence,
};

export async function collectProjectEvidence(
  deps: CollectorDeps,
  input: CollectProjectEvidenceInput,
): Promise<Record<CollectableEvidenceKind, CollectResult> & { readonly total: CollectResult }> {
  const kinds = input.kinds ?? COLLECTABLE_EVIDENCE_KINDS;
  const zero: CollectResult = { scanned: 0, created: 0, refreshed: 0 };
  const out: Record<CollectableEvidenceKind, CollectResult> = {
    survey_response: zero, interview_segment: zero, transcript_segment: zero, research_source: zero, whiteboard_note: zero,
  };
  for (const kind of new Set(kinds)) {
    out[kind] = await COLLECTORS[kind](deps, { orgId: input.orgId, projectId: input.projectId, decision: input.decision });
  }
  return { ...out, total: sumResults(Object.values(out)) };
}
