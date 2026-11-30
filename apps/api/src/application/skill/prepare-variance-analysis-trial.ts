import {
  BoundVarianceAnalysisInput, VarianceActualSource, VarianceBaselineSource, VarianceSourceTrialRequest,
} from "@repo/contracts/variance-analysis-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "b5f12e6b43c458707c22969df73626484de0d54091d4b99bac4edf4285243674";
type SourceRef = z.infer<typeof VarianceSourceTrialRequest>["actual"];

export function isExactVarianceAnalysisSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "variance-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareVarianceAnalysisTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundVarianceAnalysisInput> | null> {
  try {
    const request = VarianceSourceTrialRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success || request.data.actual.versionId === request.data.baseline.versionId) return null;
    const { projectId, actual: actualRef, baseline: baselineRef } = request.data;
    const read = async (ref: SourceRef) => {
      const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256) throw new Error("Mismatched source");
      return {
        receipt: { artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
        data: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [actualSource, baselineSource] = await Promise.all([read(actualRef), read(baselineRef)]);
    const actual = VarianceActualSource.parse(actualSource.data);
    const baseline = VarianceBaselineSource.parse(baselineSource.data);
    if (actual.currency !== baseline.currency || actual.period !== baseline.period) return null;
    const actualRows = new Map(actual.observations.map(({ sku, ...row }) => [sku, row]));
    const baselineRows = new Map(baseline.observations.map(({ sku, ...row }) => [sku, row]));
    if (actualRows.size !== actual.observations.length || baselineRows.size !== baseline.observations.length ||
        actualRows.size !== baselineRows.size) return null;
    const rows = [];
    for (const [sku, current] of actualRows) {
      const prior = baselineRows.get(sku);
      if (!prior) return null;
      rows.push({ sku, actual: current, baseline: prior });
    }
    return BoundVarianceAnalysisInput.parse({
      syntheticOnly: true, currency: actual.currency, period: actual.period, baselineKind: baseline.kind, rows,
      sources: { actual: actualSource.receipt, baseline: baselineSource.receipt },
    });
  } catch {
    return null;
  }
}

export function varianceAnalysisTrialScript(input: z.infer<typeof BoundVarianceAnalysisInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/bridge.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'variance-draft.json'), JSON.stringify(method.bridge(input)));",
    "console.log('Variance bridge saved for review.');",
    "```",
  ].join("\n");
}
