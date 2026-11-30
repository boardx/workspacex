import { createHash } from "node:crypto";
import type { StandardKnowledgeSource, TrustedContextActor } from "../agent-run/standard-context-tools";
import type { OrgId } from "../../domain/org-id";
import { verifyS003ProjectLedger } from "./verify-s003-project-ledger";

export const S003_NATIVE_SEARCH_VERSION = "1.0.1";
export const S003_NATIVE_SEARCH_DIGEST = "sha256:7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd";

interface Request {
  readonly orgId: OrgId;
  readonly initiatorUserId: string;
  readonly instanceId: string;
  readonly agentVersionId: string;
  readonly question: string;
}

/** Composed only with the native sealed current-run reader and exact qualified S003 invocation. */
export interface ScopedS003ResearchSearch {
  readonly knowledge: Pick<StandardKnowledgeSource, "read">;
  execute(input: Request & { readonly skillVersion: string; readonly subjectVersionDigest: string }): Promise<{
    readonly actor: TrustedContextActor;
    readonly subjectVersionDigest: string;
    readonly ledger: unknown;
  } | null>;
}

export async function prepareS003ResearchMaterials(search: ScopedS003ResearchSearch, request: Request) {
  const result = await search.execute({
    ...request, skillVersion: S003_NATIVE_SEARCH_VERSION, subjectVersionDigest: S003_NATIVE_SEARCH_DIGEST,
  });
  if (!result || result.subjectVersionDigest !== S003_NATIVE_SEARCH_DIGEST ||
      result.actor.orgId !== request.orgId || result.actor.userId !== request.initiatorUserId ||
      !result.actor.projectId || !result.actor.threadId) return null;

  const checked = await verifyS003ProjectLedger(search.knowledge, result.actor, result.ledger, request.question);
  if (!checked) return null;
  type VerifiedHit = (typeof checked.verified)[number];
  type Material = Pick<VerifiedHit, "sourceId" | "versionId" | "citationAnchor" | "accessibleAt"> & { ref: string; text: string };
  const materials = new Map<string, Material>();
  for (const hit of checked.verified) {
    const { sourceId, versionId, citationAnchor, excerpt, accessibleAt } = hit;
    const ref = "s003:" + createHash("sha256").update(JSON.stringify([
      sourceId, versionId, citationAnchor.anchor.kind, citationAnchor.anchor.locator, excerpt,
    ])).digest("hex");
    materials.set(ref, { ref, text: excerpt, sourceId, versionId, citationAnchor, accessibleAt });
  }
  return {
    materials: [...materials.values()],
    unavailableHitCount: checked.unavailableHitIds.length,
    semanticSupportVerified: false,
  };
}
