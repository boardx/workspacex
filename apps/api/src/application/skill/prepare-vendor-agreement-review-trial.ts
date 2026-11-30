import { VendorAgreementReviewCandidateInput } from "@repo/contracts/vendor-agreement-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "651fc15c5174bbf38ec05cbb8a283c9517ac382d6efd401d3e7ff6a330f66e78";
const ref = VendorAgreementReviewCandidateInput.shape.agreement.shape.source.extend({
  artifactId: z.string().min(1).max(80),
});
const request = VendorAgreementReviewCandidateInput.omit({ agreement: true, checklist: true }).extend({
  compatibility: z.literal("S105-project-vendor-agreement-review-v1"),
  agreement: ref,
  checklist: ref,
});
const synthetic = { syntheticOnly: z.literal(true) };
const agreementFile = VendorAgreementReviewCandidateInput.shape.agreement.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("agreement"),
  jurisdiction: VendorAgreementReviewCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = VendorAgreementReviewCandidateInput.shape.checklist.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("checklist"),
});

export function isExactVendorAgreementReviewCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "vendor-agreement-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies a project already scoped to its isolated synthetic context. */
export async function prepareSyntheticVendorAgreementReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof VendorAgreementReviewCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.agreement.artifactId === parsed.checklist.artifactId ||
        parsed.agreement.versionId === parsed.checklist.versionId) return null;

    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S105_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [documentData, checklistData] = await Promise.all([read(parsed.agreement), read(parsed.checklist)]);
    const agreement = agreementFile.parse(documentData);
    const checklist = checklistFile.parse(checklistData);
    if (agreement.jurisdiction !== parsed.scope.jurisdiction) return null;
    return VendorAgreementReviewCandidateInput.parse({
      syntheticOnly: true,
      intent: parsed.intent,
      scope: parsed.scope,
      agreement: { source: { versionId: parsed.agreement.versionId, sha256: parsed.agreement.sha256 }, commitments: agreement.commitments, renewal: agreement.renewal },
      checklist: { source: { versionId: parsed.checklist.versionId, sha256: parsed.checklist.sha256 }, jurisdiction: checklist.jurisdiction, services: checklist.services, maxNoticeDays: checklist.maxNoticeDays },
    });
  } catch {
    return null;
  }
}
