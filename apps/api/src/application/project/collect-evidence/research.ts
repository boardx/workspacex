/**
 * Deep-research sources -> evidence units (`source_kind = research_source`).
 *
 * Granularity: one unit per accepted (`decision = accepted`) source, `sourceRef = sourceId`; excerpt is
 * "source title -- summary" (preferring the model-curated `presentation.summary`, falling back to the
 * start of the fetched body); `locator` is an empty object (web sources have no page/timestamp);
 * speaker is null (sources are articles, not people). Pending / excluded sources are not collected.
 */
import type { UpsertEvidenceCommand } from "../project-evidence-ports";
import { clipExcerpt, disclosedOrNull, EMPTY_RESULT, upsertAll, type CollectorDeps, type CollectorInput, type CollectResult } from "./shared";

export async function collectResearchEvidence(deps: CollectorDeps, input: CollectorInput): Promise<CollectResult> {
  const docs = disclosedOrNull(await deps.sources.researchSessionsOf(input.orgId, input.projectId), input.decision);
  if (docs === null) return EMPTY_RESULT;
  const commands: UpsertEvidenceCommand[] = docs.flatMap((doc) =>
    doc.sources.map((src) => ({
      orgId: input.orgId,
      projectId: input.projectId,
      sourceKind: "research_source" as const,
      resourceId: doc.sessionId,
      sourceRef: src.sourceId,
      excerpt: clipExcerpt(src.title && src.summary ? `${src.title} — ${src.summary}` : src.summary || src.title),
      locator: {},
      speakerLabel: null,
      resourceTitle: doc.title,
    })),
  );
  return upsertAll(deps.evidence, commands);
}
