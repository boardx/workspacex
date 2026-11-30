import {
  BoundPerformanceAnalysisInput, PerformanceAnalysisSourceRequest, PerformanceBudgetSource, PerformanceSeriesSource,
} from "@repo/contracts/performance-analysis-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "8baca87d5a3f47644af1bf2c35ab8347f73321e5cccb3a9d210f8339ad0deb86";
type SourceRef = z.infer<typeof PerformanceAnalysisSourceRequest>["baseline"];

export function isExactPerformanceAnalysisSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "performance-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function preparePerformanceAnalysisTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundPerformanceAnalysisInput> | null> {
  try {
    const request = PerformanceAnalysisSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Performance source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [baseline, candidate, budget] = await Promise.all([read(request.baseline), read(request.candidate), read(request.budget)]);
    if (new Set([baseline.source.artifactId, candidate.source.artifactId, budget.source.artifactId]).size !== 3) return null;
    const left = PerformanceSeriesSource.parse(baseline.raw);
    const right = PerformanceSeriesSource.parse(candidate.raw);
    const control = PerformanceBudgetSource.parse(budget.raw);
    if (left.kind !== "baseline" || right.kind !== "candidate" || left.operation !== right.operation ||
        control.operation !== right.operation || control.workloadRef !== right.workloadRef) return null;
    return BoundPerformanceAnalysisInput.parse({
      syntheticOnly: true, operation: right.operation, budgetP95Ms: control.budgetP95Ms,
      baseline: { evidenceRef: baseline.source.artifactId, workloadRef: left.workloadRef, samples: left.samples },
      candidate: { evidenceRef: candidate.source.artifactId, workloadRef: right.workloadRef, samples: right.samples },
      sources: { projectId, baseline: baseline.source, candidate: candidate.source, budget: budget.source },
    });
  } catch {
    return null;
  }
}

export function performanceAnalysisTrialScript(input: z.infer<typeof BoundPerformanceAnalysisInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'latency-comparison-draft.json'), JSON.stringify(compare(input)));",
    "console.log('Latency comparison draft prepared for human review.');",
    "```",
  ].join("\n");
}
