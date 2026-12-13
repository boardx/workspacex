/**
 * Personal transcript segments -> evidence units (`source_kind = transcript_segment`).
 *
 * Granularity: one unit per finalized transcript segment (`recording_segments.status = final`),
 * `sourceRef = segmentId`; `locator` carries segment index and time anchor (if present); speaker
 * uses channel id (null if no person name resolved).
 * ⚠ Only collects recording segments: since F167 personal transcripts also have an editable full-body
 * `content`, which lacks segment-level references and is not collected.
 */
import type { UpsertEvidenceCommand } from "../project-evidence-ports";
import type { TranscriptSegmentSource } from "./ports";
import { clipExcerpt, disclosedOrNull, EMPTY_RESULT, upsertAll, type CollectorDeps, type CollectorInput, type CollectResult } from "./shared";

/** Transcript segment -> evidence command (interview recording segments use this too, with different `sourceKind` / `resourceId`). */
export function segmentCommand(
  input: CollectorInput,
  sourceKind: "transcript_segment" | "interview_segment",
  resourceId: string,
  resourceTitle: string,
  seg: TranscriptSegmentSource,
): UpsertEvidenceCommand {
  return {
    orgId: input.orgId,
    projectId: input.projectId,
    sourceKind,
    resourceId,
    sourceRef: seg.segmentId,
    excerpt: clipExcerpt(seg.text),
    locator: {
      ordinal: seg.ordinal,
      ...(seg.startMs !== null ? { startMs: seg.startMs } : {}),
      ...(seg.endMs !== null ? { endMs: seg.endMs } : {}),
    },
    speakerLabel: seg.speakerLabel,
    resourceTitle,
  };
}

export async function collectTranscriptEvidence(deps: CollectorDeps, input: CollectorInput): Promise<CollectResult> {
  const docs = disclosedOrNull(await deps.sources.transcriptionsOf(input.orgId, input.projectId), input.decision);
  if (docs === null) return EMPTY_RESULT;
  const commands = docs.flatMap((doc) =>
    doc.segments.map((seg) => segmentCommand(input, "transcript_segment", doc.transcriptionId, doc.title, seg)),
  );
  return upsertAll(deps.evidence, commands);
}
