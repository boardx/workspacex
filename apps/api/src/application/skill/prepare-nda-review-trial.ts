import { NdaReviewCandidateInput } from "@repo/contracts/nda-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "06f26e742332b44990c1979aa19476090c141f649e28bb4cc2a42ea2f21a211b";
const ref = NdaReviewCandidateInput.shape.nda.shape.source.extend({
  artifactId: z.string().min(1).max(80),
});
const request = NdaReviewCandidateInput.omit({ nda: true, checklist: true }).extend({
  compatibility: z.literal("S104-project-nda-review-v1"),
  nda: ref,
  checklist: ref,
});
const synthetic = { syntheticOnly: z.literal(true) };
const ndaFile = NdaReviewCandidateInput.shape.nda.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("nda"),
  jurisdiction: NdaReviewCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = NdaReviewCandidateInput.shape.checklist.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("checklist"),
});

export function isExactNdaReviewCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "nda-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies a project already scoped to its isolated synthetic context. */
export async function prepareSyntheticNdaReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof NdaReviewCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.nda.artifactId === parsed.checklist.artifactId ||
        parsed.nda.versionId === parsed.checklist.versionId) return null;

    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S104_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [documentData, checklistData] = await Promise.all([read(parsed.nda), read(parsed.checklist)]);
    const nda = ndaFile.parse(documentData);
    const checklist = checklistFile.parse(checklistData);
    if (nda.jurisdiction !== parsed.scope.jurisdiction) return null;
    return NdaReviewCandidateInput.parse({
      syntheticOnly: true,
      intent: parsed.intent,
      scope: parsed.scope,
      nda: { source: { versionId: parsed.nda.versionId, sha256: parsed.nda.sha256 }, partyIds: nda.partyIds, obligations: nda.obligations },
      checklist: { source: { versionId: parsed.checklist.versionId, sha256: parsed.checklist.sha256 }, jurisdiction: checklist.jurisdiction, requireBothDirections: checklist.requireBothDirections, maxFixedDays: checklist.maxFixedDays },
    });
  } catch {
    return null;
  }
}
