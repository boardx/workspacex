/**
 * #4615 (PROP-PROJECT-WORKSPACE-001 §3.2) Whiteboard sticky notes / text blocks → evidence units (`source_kind = whiteboard_note`).
 *
 * Granularity: **one sticky note / text block per unit** (`sourceRef = <boardId>:<objectId>` --
 * object ids are only unique within a board, so the idempotency key `(org_id, source_kind, source_ref)`
 * includes the board id). Excerpts go through `clipExcerpt` (≤ 280); `resourceTitle` = board name;
 * `locator.ordinal` = reading order on the board; speaker = author display name, or `null` if
 * unavailable (no guessing). Blank notes are skipped (`upsertAll` skips empty excerpts). Collects
 * only **live** objects on the board (deleted objects are absent from the snapshot).
 */
import type { UpsertEvidenceCommand } from "../project-evidence-ports";
import { clipExcerpt, disclosedOrNull, EMPTY_RESULT, upsertAll, type CollectorDeps, type CollectorInput, type CollectResult } from "./shared";

export function whiteboardNoteRef(boardId: string, objectId: string): string {
  return `${boardId}:${objectId}`;
}

export async function collectWhiteboardEvidence(deps: CollectorDeps, input: CollectorInput): Promise<CollectResult> {
  const docs = disclosedOrNull(await deps.sources.whiteboardsOf(input.orgId, input.projectId), input.decision);
  if (docs === null) return EMPTY_RESULT;
  const commands: UpsertEvidenceCommand[] = [];
  for (const doc of docs) {
    for (const note of doc.notes) {
      commands.push({
        orgId: input.orgId,
        projectId: input.projectId,
        sourceKind: "whiteboard_note",
        resourceId: doc.boardId,
        sourceRef: whiteboardNoteRef(doc.boardId, note.objectId),
        excerpt: clipExcerpt(note.text),
        locator: note.ordinal > 0 ? { ordinal: note.ordinal } : {},
        speakerLabel: note.authorLabel,
        resourceTitle: doc.title,
      });
    }
  }
  return upsertAll(deps.evidence, commands);
}
