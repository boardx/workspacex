import { OkrAlignmentCandidateInput, OkrAlignmentFixture } from "@repo/contracts/okr-alignment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S198-project-okr-setup-v1"),
  source: OkrAlignmentCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactOkrAlignmentCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "okr-alignment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "17b16ec20ca5cca0bbfd2c08f0316f6fa7323c94d9760abdc9b76f21660caa67";
}

/** Prepare only a source-verified synthetic worksheet for the cycle setup check. */
export async function prepareOkrAlignmentTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const request = Request.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = request.data;
    const { bytes, metadata } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const fixture = OkrAlignmentFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return OkrAlignmentCandidateInput.parse({
      ...fixture, syntheticOnly: true, mode: "cycle-setup-check",
      source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}
