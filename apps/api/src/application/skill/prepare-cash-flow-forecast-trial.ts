import {
  BoundCashFlowForecastInput, CashFlowForecastSourceRequest, CashFlowOpeningSource, CashFlowScenarioSource,
} from "@repo/contracts/cash-flow-forecast-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "881eddc7e228741c4881166d241fe9e69886f3194d3a538618446bad39063fa9";
type SourceRef = z.infer<typeof CashFlowForecastSourceRequest>["opening"];

export function isExactCashFlowForecastSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "cash-flow-forecast" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareCashFlowForecastTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundCashFlowForecastInput> | null> {
  try {
    const request = CashFlowForecastSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Forecast source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [opening, base, downside] = await Promise.all([read(request.opening), read(request.base), read(request.downside)]);
    if (new Set([opening.source.artifactId, base.source.artifactId, downside.source.artifactId]).size !== 3) return null;
    const balances = CashFlowOpeningSource.parse(opening.raw);
    const baseScenario = CashFlowScenarioSource.parse(base.raw);
    const downsideScenario = CashFlowScenarioSource.parse(downside.raw);
    const { currency, startDate, endDate } = balances;
    if (baseScenario.kind !== "base" || downsideScenario.kind !== "downside" ||
        [baseScenario, downsideScenario].some(scenario => scenario.currency !== currency ||
          scenario.startDate !== startDate || scenario.endDate !== endDate)) return null;
    return BoundCashFlowForecastInput.parse({
      syntheticOnly: true, currency, startDate, endDate, opening: balances.opening,
      scenarios: { base: baseScenario.movements, downside: downsideScenario.movements },
      sources: { projectId, opening: opening.source, base: base.source, downside: downside.source },
    });
  } catch {
    return null;
  }
}

export function cashFlowForecastTrialScript(input: z.infer<typeof BoundCashFlowForecastInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { forecast } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/forecast.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'cash-flow-forecast-draft.json'), JSON.stringify(forecast(input)));",
    "console.log('Cash flow draft prepared for human review.');",
    "```",
  ].join("\n");
}
