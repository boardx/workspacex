import { RenewalRadarCandidateInput } from "@repo/contracts/renewal-radar-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "dc63152015305eda5180e0811941ee4ef1b82cdaa35137407a5d9b51bd10de05";
const ref = RenewalRadarCandidateInput.shape.snapshot.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RenewalRadarCandidateInput.omit({ snapshot: true, policy: true }).extend({
  compatibility: z.literal("S033-project-renewal-radar-v1"), snapshot: ref, policy: ref,
});
const syntheticOnly = z.literal(true);
const projectId = RenewalRadarCandidateInput.shape.scope.shape.projectId;
const snapshotFile = RenewalRadarCandidateInput.shape.snapshot.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("renewal-contract-snapshot"), asOf: RenewalRadarCandidateInput.shape.scope.shape.asOf,
});
const policyFile = RenewalRadarCandidateInput.shape.policy.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("renewal-lead-policy"),
});

export function isExactRenewalRadarCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "renewal-radar" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRenewalRadarTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RenewalRadarCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.snapshot.artifactId === parsed.policy.artifactId ||
        parsed.snapshot.versionId === parsed.policy.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S033_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [snapshotArtifact, policyArtifact] = await Promise.all([read(parsed.snapshot), read(parsed.policy)]);
    const { kind: _snapshotKind, syntheticOnly: _snapshotSynthetic, projectId: snapshotProject, asOf, ...snapshot } =
      snapshotFile.parse(snapshotArtifact.raw);
    const { kind: _policyKind, syntheticOnly: _policySynthetic, projectId: policyProject, ...policy } = policyFile.parse(policyArtifact.raw);
    if (snapshotProject !== actor.projectId || policyProject !== actor.projectId ||
        asOf !== parsed.scope.asOf) return null;
    return RenewalRadarCandidateInput.parse({
      syntheticOnly: true, mode: parsed.mode, scope: parsed.scope,
      snapshot: { ...snapshot, source: snapshotArtifact.source },
      policy: { ...policy, source: policyArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareRenewalRadarTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRenewalRadarTrial(sources, trusted, sampleInput) : null;
}
