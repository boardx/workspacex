import { RecruitingPipelineCandidateInput } from "@repo/contracts/recruiting-pipeline-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "4b5b8c7b02832476cd12003e2321af234ed2346df84dad5173fe32b54e16576b";
const ref = RecruitingPipelineCandidateInput.shape.snapshot.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RecruitingPipelineCandidateInput.omit({ snapshot: true, policy: true }).extend({
  compatibility: z.literal("S131-project-recruiting-pipeline-v1"), snapshot: ref, policy: ref,
});
const syntheticOnly = z.literal(true);
const projectId = RecruitingPipelineCandidateInput.shape.scope.shape.projectId;
const snapshotFile = RecruitingPipelineCandidateInput.shape.snapshot.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("recruiting-aggregate-snapshot"), jurisdiction: RecruitingPipelineCandidateInput.shape.scope.shape.jurisdiction,
});
const policyFile = RecruitingPipelineCandidateInput.shape.policy.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("recruiting-operations-policy"),
});

export function isExactRecruitingPipelineCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "recruiting-pipeline" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRecruitingPipelineTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RecruitingPipelineCandidateInput> | null> {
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
        throw new Error("S131_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [snapshotArtifact, policyArtifact] = await Promise.all([read(parsed.snapshot), read(parsed.policy)]);
    const { kind: _snapshotKind, syntheticOnly: _snapshotSynthetic, projectId: snapshotProject, jurisdiction, ...snapshot } =
      snapshotFile.parse(snapshotArtifact.raw);
    const { kind: _policyKind, syntheticOnly: _policySynthetic, projectId: policyProject, ...policy } = policyFile.parse(policyArtifact.raw);
    if (snapshotProject !== actor.projectId || policyProject !== actor.projectId ||
        snapshot.periodId !== parsed.scope.periodId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return RecruitingPipelineCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      snapshot: { ...snapshot, source: snapshotArtifact.source },
      policy: { ...policy, source: policyArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareRecruitingPipelineTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRecruitingPipelineTrial(sources, trusted, sampleInput) : null;
}
