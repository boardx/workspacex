import { CompetitiveAnalysisCandidateInput, CompetitiveAnalysisFixture } from "@repo/contracts/competitive-analysis-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

import { verifyCompetitiveAnalysisTrial } from "./verify-competitive-analysis-trial";

const Request = z.object({
  compatibility: z.literal("S008-project-competitive-matrix-v1"),
  source: CompetitiveAnalysisCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactCompetitiveAnalysisCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "competitive-analysis" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "efdc088544a3256aae12a7a22c1dbb74f1669599a0815954235338e881d84f0f";
}

/** Prepare only a source-verified synthetic worksheet for the provisional comparison matrix. */
export async function prepareCompetitiveAnalysisTrial(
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

    const fixture = CompetitiveAnalysisFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return CompetitiveAnalysisCandidateInput.parse({
      ...fixture, syntheticOnly: true, mode: "landscape",
      source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareCompetitiveAnalysisTrial>>>;
const matrixFile = "competitive-evidence-matrix.json";

export function targetsCompetitiveAnalysisTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (isExactCompetitiveAnalysisCandidate(skill)) return true;
  if (skill.stableName !== "competitive-analysis") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === "S008-project-competitive-matrix-v1";
  } catch {
    return false;
  }
}

export function competitiveAnalysisTrialScript(input: Prepared): string {
  const encoded = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { matrix } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/matrix.cjs'));",
    `const input = JSON.parse(Buffer.from('${encoded}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${matrixFile}'), JSON.stringify(matrix(input)));`,
    "```",
  ].join("\n");
}

export function matchesCompetitiveAnalysisDraft(input: Prepared, files: readonly { name: string; contentBase64: string }[]): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== matrixFile) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    return verifyCompetitiveAnalysisTrial(input, JSON.parse(text));
  } catch {
    return false;
  }
}
