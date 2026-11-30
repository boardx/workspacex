import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const request = z.object({
  projectId: id, accountId: id, periodId: id,
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

const snapshot = request.pick({ projectId: true, accountId: true, periodId: true }).extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("account-commercial-evidence"),
  overdueDays: z.number().int().min(0).max(3_650).nullable(),
  contractionObserved: z.boolean().nullable(),
  anchor: id,
});

export type S035CommercialFinding = "red" | "amber" | "green" | "not-visible";

/** Checks only the receivables/contraction branch. W017 still needs same-run S033 and its account mapping. */
export async function readS035CommercialEvidence(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  input: unknown,
) {
  const ref = request.safeParse(input);
  if (!ref.success) return null;
  const { projectId, accountId, periodId, artifactId, versionId, sha256 } = ref.data;
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (!trusted || trusted.projectId !== projectId) return null;

  try {
    const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, trusted.projectId, {
      versionId, expectedSha256: sha256,
    });
    if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
        metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) return null;
    const data = snapshot.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (data.projectId !== projectId || data.accountId !== accountId || data.periodId !== periodId) return null;

    let finding: S035CommercialFinding = "not-visible";
    if (data.overdueDays !== null && data.overdueDays > 60) finding = "red";
    else if (data.contractionObserved === true) finding = "amber";
    else if (data.overdueDays !== null && data.contractionObserved === false) finding = "green";
    return {
      accountId, periodId, finding,
      evidence: { artifactId, versionId, sha256, anchor: data.anchor },
      complete: data.overdueDays !== null && data.contractionObserved !== null,
      renewalEvidence: "unavailable" as const,
      humanReviewRequired: true as const,
    };
  } catch {
    return null;
  }
}
