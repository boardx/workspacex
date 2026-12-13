/**
 * Chat message evidence -> evidence unit backfill (`source_kind = chat_message`, B3-T1 item 5).
 *
 * Before the extractor (F06) writes message anchors into `claim_message_evidence`, this upserts
 * a `project_evidence` row for each message anchor in a **project-scoped thread**
 * (`chat_threads.project_id` non-null) with `resourceId = threadId`, `sourceRef = messageId`,
 * and the anchor's excerpt, then writes the unit id back onto the batch (`evidenceId`) so the
 * executor persists it into the `evidence_id` column.
 * Personal threads / non-conversation batches are returned untouched. Applies to newly ingested
 * data only; does not migrate historical data.
 *
 * ⚠ No user authorization context is available here (background worker): only reads thread
 * ownership + title (`chatThreadProject`); message text comes from the batch itself.
 * Speaker: the batch has no author info, so this slice records `null` (whether to include names
 * will be revisited in B3-T5 observer redaction).
 */
import type { OntologyBatch, OntologyClaimInput, OntologyEvidenceInput } from "../../../domain/knowledge-graph/ontology-batch";
import type { OrgId } from "../../../domain/org-id";
import type { ProjectEvidencePort } from "../project-evidence-ports";
import type { ProjectEvidenceSourcePort } from "./ports";
import { clipExcerpt } from "./shared";

export interface ChatEvidenceDeps {
  readonly sources: Pick<ProjectEvidenceSourcePort, "chatThreadProject">;
  readonly evidence: Pick<ProjectEvidencePort, "upsert">;
}

/**
 * Returns a new batch with `evidenceId` populated; ineligible batches are returned **as-is**
 * (same reference, so callers can tell if anything changed).
 * A message appearing multiple times in the batch (cited by multiple claims) is upserted only once.
 */
export async function attachChatMessageEvidence(deps: ChatEvidenceDeps, orgId: OrgId, batch: OntologyBatch): Promise<OntologyBatch> {
  if (batch.scope.kind !== "chat_session") return batch;
  const hasMessageEvidence = batch.claims.some((c) => c.evidence.some((e) => "messageId" in e));
  if (!hasMessageEvidence) return batch;
  const thread = await deps.sources.chatThreadProject(orgId, batch.scope.id);
  if (thread === null) return batch;

  const ids = new Map<string, string>();
  const claims: OntologyClaimInput[] = [];
  for (const c of batch.claims) {
    const evidence: OntologyEvidenceInput[] = [];
    for (const e of c.evidence) {
      if (!("messageId" in e)) { evidence.push(e); continue; }
      const excerpt = clipExcerpt(e.excerpt);
      // Anchors without an excerpt cannot form an evidence unit (the executor backfills anchor excerpts from message start, but units shouldn't store empty strings).
      if (excerpt === "") { evidence.push(e); continue; }
      let evidenceId = ids.get(e.messageId);
      if (evidenceId === undefined) {
        const out = await deps.evidence.upsert({
          orgId,
          projectId: thread.projectId,
          sourceKind: "chat_message",
          resourceId: batch.scope.id,
          sourceRef: e.messageId,
          excerpt,
          locator: {},
          speakerLabel: null,
          resourceTitle: thread.title,
        });
        evidenceId = out.id;
        ids.set(e.messageId, evidenceId);
      }
      evidence.push({ ...e, evidenceId });
    }
    claims.push({ ...c, evidence });
  }
  return { ...batch, claims };
}
