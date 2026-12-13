/**
 * Interview segments -> evidence units (`source_kind = interview_segment`).
 *
 * Two sources sharing the same `resourceId` (interview ID):
 *   - Recording transcript segments (finalized segments of `recording_sessions.source_type = interview`), `sourceRef = segmentId`, same shape as personal transcription;
 *   - Summary quotes (`interview_quotes`, verbatim quotes frozen at extraction time), `sourceRef = quoteId`, with speaker set to the resolved interviewee name.
 * Interview ownership is determined directly via `interview_sessions.project_id` rather than a join table -- so there is
 * no "mount" action to trigger collection; it is collected only when the aggregator `collectProjectEvidence` runs
 * (incidentally when mounting other resources, and prior to B3-T2 graph ingestion).
 */
import type { UpsertEvidenceCommand } from "../project-evidence-ports";
import { clipExcerpt, disclosedOrNull, EMPTY_RESULT, upsertAll, type CollectorDeps, type CollectorInput, type CollectResult } from "./shared";
import { segmentCommand } from "./transcript";

export async function collectInterviewEvidence(deps: CollectorDeps, input: CollectorInput): Promise<CollectResult> {
  const docs = disclosedOrNull(await deps.sources.interviewsOf(input.orgId, input.projectId), input.decision);
  if (docs === null) return EMPTY_RESULT;
  const commands: UpsertEvidenceCommand[] = [];
  for (const doc of docs) {
    for (const seg of doc.segments) commands.push(segmentCommand(input, "interview_segment", doc.interviewId, doc.title, seg));
    for (const q of doc.quotes) {
      commands.push({
        orgId: input.orgId,
        projectId: input.projectId,
        sourceKind: "interview_segment",
        resourceId: doc.interviewId,
        sourceRef: q.quoteId,
        excerpt: clipExcerpt(q.text),
        locator: {},
        speakerLabel: q.speakerLabel,
        resourceTitle: doc.title,
      });
    }
  }
  return upsertAll(deps.evidence, commands);
}
