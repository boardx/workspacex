import { ScenarioAnalysisCandidateInput, ScenarioAnalysisFixture } from "@repo/contracts/scenario-analysis-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S013-project-scenario-v1"),
  source: ScenarioAnalysisCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactScenarioAnalysisCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "scenario-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "ff762e8da4204cd13551576a2144445e24d33de97fbbfb051ffefc59707a82d5";
}

/** Only a pre-authorized synthetic project can provide the provisional assumptions. */
export async function prepareScenarioAnalysisTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const envelope = Request.safeParse(JSON.parse(sampleInput));
    if (!envelope.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = envelope.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const fixture = ScenarioAnalysisFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return ScenarioAnalysisCandidateInput.parse({
      ...fixture, syntheticOnly: true, source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}
