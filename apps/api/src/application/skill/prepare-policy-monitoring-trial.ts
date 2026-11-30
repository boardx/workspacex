import { PolicyMonitoringCandidateInput } from "@repo/contracts/policy-monitoring-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "ed98f61dad60407fb8b2b11be4837ec17ea3576df3cca6583870408990363271";
const ref = PolicyMonitoringCandidateInput.shape.baseline.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = PolicyMonitoringCandidateInput.omit({ baseline: true, current: true }).extend({
  compatibility: z.literal("S110-project-policy-revisions-v1"),
  baseline: ref,
  current: ref,
});
const snapshotFile = PolicyMonitoringCandidateInput.shape.baseline.omit({ source: true }).extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("internal-policy-revision"),
});

export function isExactPolicyMonitoringCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "policy-monitoring" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an already scoped isolated synthetic project. */
export async function prepareSyntheticPolicyMonitoringTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof PolicyMonitoringCandidateInput> | null> {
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
        throw new Error("S110_SOURCE_MISMATCH");
      }
      const { kind: _kind, syntheticOnly: _synthetic, ...snapshot } =
        snapshotFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      return { ...snapshot, source: { versionId, sha256 } };
    };
    const [baseline, current] = await Promise.all([read(parsed.baseline), read(parsed.current)]);
    if (baseline.policyId !== parsed.scope.policyId || current.policyId !== parsed.scope.policyId ||
        baseline.revisedOn >= current.revisedOn) return null;
    return PolicyMonitoringCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope, baseline, current,
    });
  } catch {
    return null;
  }
}
