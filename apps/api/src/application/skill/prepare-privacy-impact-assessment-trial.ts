import { PrivacyImpactAssessmentCandidateInput } from "@repo/contracts/privacy-impact-assessment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "4a3b4b45b5981d55210311471674e1cb759396aa4f16484bef76c2abd36a5741";
const ref = PrivacyImpactAssessmentCandidateInput.shape.inventory.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = PrivacyImpactAssessmentCandidateInput.omit({ inventory: true, checklist: true }).extend({
  compatibility: z.literal("S124-project-privacy-impact-v1"), inventory: ref, checklist: ref,
});
const syntheticOnly = z.literal(true);
const inventoryFile = PrivacyImpactAssessmentCandidateInput.shape.inventory.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("privacy-field-inventory"), jurisdiction: PrivacyImpactAssessmentCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = PrivacyImpactAssessmentCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("privacy-purpose-checklist"),
});

export function isExactPrivacyImpactAssessmentCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "privacy-impact-assessment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticPrivacyImpactAssessmentTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof PrivacyImpactAssessmentCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.inventory.artifactId === parsed.checklist.artifactId ||
        parsed.inventory.versionId === parsed.checklist.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S124_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [inventoryArtifact, checklistArtifact] = await Promise.all([read(parsed.inventory), read(parsed.checklist)]);
    const { kind: _inventoryKind, syntheticOnly: _inventorySynthetic, jurisdiction, ...inventory } =
      inventoryFile.parse(inventoryArtifact.raw);
    const { kind: _checklistKind, syntheticOnly: _checklistSynthetic, ...checklist } = checklistFile.parse(checklistArtifact.raw);
    if (inventory.assessmentId !== parsed.scope.assessmentId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return PrivacyImpactAssessmentCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      inventory: { ...inventory, source: inventoryArtifact.source },
      checklist: { ...checklist, source: checklistArtifact.source },
    });
  } catch {
    return null;
  }
}
