import { MatterUpdateCandidateInput } from "@repo/contracts/matter-update-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "eaf8fab95fc5aee6c50d8dee644becddd4873ad4183c6787089c94e66bd9fcd6";
const ref = MatterUpdateCandidateInput.shape.baseline.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = MatterUpdateCandidateInput.omit({ baseline: true, current: true }).extend({
  compatibility: z.literal("S115-project-matter-update-v1"),
  baseline: ref,
  current: ref,
});
const snapshotFile = MatterUpdateCandidateInput.shape.baseline.omit({ source: true }).extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("matter-status-snapshot"),
});

export function isExactMatterUpdateCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "matter-update" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an already scoped isolated synthetic project. */
export async function prepareSyntheticMatterUpdateTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof MatterUpdateCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.baseline.artifactId === parsed.current.artifactId ||
        parsed.baseline.versionId === parsed.current.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S115_SOURCE_MISMATCH");
      }
      const { kind: _kind, syntheticOnly: _synthetic, ...snapshot } =
        snapshotFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      return { ...snapshot, source: { versionId, sha256 } };
    };
    const [baseline, current] = await Promise.all([read(parsed.baseline), read(parsed.current)]);
    if (baseline.matterId !== parsed.scope.matterId || current.matterId !== parsed.scope.matterId ||
        baseline.observedOn >= current.observedOn) return null;
    return MatterUpdateCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope, baseline, current,
    });
  } catch {
    return null;
  }
}
