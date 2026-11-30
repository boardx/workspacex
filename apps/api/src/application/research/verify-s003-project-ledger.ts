import { createHash } from "node:crypto";
import { KnowledgeReadInput, KnowledgeReadOutput } from "@repo/contracts/standard-context-tools";
import { S003OutputSchema } from "@repo/contracts/work-skill-evidence-ledger";
import type { StandardKnowledgeSource, TrustedContextActor } from "../agent-run/standard-context-tools";

/** Verify the provenance of indexed hits before handing a project search ledger to a downstream stage.
 * Relation labels and claims are not reviewed here and remain the responsibility of evidence appraisal.
 */
export async function verifyS003ProjectLedger(
  source: Pick<StandardKnowledgeSource, "read">,
  actor: TrustedContextActor,
  candidateLedger: unknown,
  expectedQuestion?: string,
) {
  const ledger = S003OutputSchema.safeParse(candidateLedger);
  if (!ledger.success || !actor.projectId || (expectedQuestion !== undefined && ledger.data.question !== expectedQuestion)) return null;
  const projectId = actor.projectId;
  const scope = ledger.data.scopeDeclared;
  if (scope.projectIds.length !== 1 || scope.projectIds[0] !== projectId ||
      scope.scopes.length === 0 || scope.scopes.some(value => value === "current-files") ||
      ledger.data.items.some(item => item.hits.length > 10)) return null;

  const flagged = new Set(ledger.data.injectionFlags.map(flag => flag.hitId));
  const hitIds = ledger.data.items.flatMap(item => item.hits.map(hit => hit.hitId));
  if (new Set(hitIds).size !== hitIds.length ||
      new Set(ledger.data.items.map(item => item.itemId)).size !== ledger.data.items.length) return null;

  const verified = [];
  const unavailableHitIds: string[] = [];
  for (const item of ledger.data.items) {
    for (const hit of item.hits) {
      const request = KnowledgeReadInput.safeParse({ projectId, sourceId: hit.sourceId, versionId: hit.versionId });
      if (item.status === "blocked" || item.status === "not-found-in-scope" ||
          flagged.has(hit.hitId) || !request.success || !hit.excerpt.trim() || !hit.sourceId.startsWith("segment:")) {
        unavailableHitIds.push(hit.hitId);
        continue;
      }
      try {
        const read = KnowledgeReadOutput.parse(await source.read(actor, request.data));
        const anchor = read.citationAnchor;
        const textDigest = createHash("sha256").update(read.content, "utf8").digest("hex");
        if (read.truncated || read.contentKind !== "indexed-segment" || anchor.kind !== "indexed-segment" ||
            anchor.projectId !== projectId || read.sourceId !== hit.sourceId || read.sourceVersion !== hit.versionId ||
            `segment:${anchor.segmentId}` !== hit.sourceId ||
            `${anchor.artifactVersionId}@sha256:${textDigest}` !== read.sourceVersion ||
            `${anchor.anchor.kind}:${anchor.anchor.locator}` !== hit.citationAnchor || !read.content.includes(hit.excerpt)) {
          unavailableHitIds.push(hit.hitId);
          continue;
        }

        verified.push({ itemId: item.itemId, hitId: hit.hitId, sourceId: read.sourceId,
          versionId: read.sourceVersion, citationAnchor: anchor, accessibleAt: read.accessibleAt, excerpt: hit.excerpt });
      } catch {
        unavailableHitIds.push(hit.hitId);
      }
    }
  }
  return { verified, unavailableHitIds };
}
