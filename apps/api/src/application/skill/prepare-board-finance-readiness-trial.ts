import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { BoundBoardFinanceReadinessInput, BoardFinanceReadinessRequest } from "@repo/contracts/board-finance-readiness-candidate";
import { BoundCashFlowForecastOutput } from "@repo/contracts/cash-flow-forecast-candidate";
import { BoundOperatingForecastOutput } from "@repo/contracts/operating-forecast-candidate";
import { BoundVarianceAnalysisOutput } from "@repo/contracts/variance-analysis-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactCashFlowForecastSourceCandidate, prepareCashFlowForecastTrial } from "./prepare-cash-flow-forecast-trial";
import { isExactOperatingForecastSourceCandidate, prepareOperatingForecastTrial } from "./prepare-operating-forecast-trial";
import { isExactVarianceAnalysisSourceCandidate, prepareVarianceAnalysisTrial } from "./prepare-variance-analysis-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const candidateDigest = "b022539ea8cbe53ea414edaa2b03324a7cf8912f88dc5bca8e14d013e11c5096";
type Ref = NonNullable<z.infer<typeof BoardFinanceReadinessRequest>["operating"]>;

export function isExactBoardFinanceReadinessSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "board-finance-pack" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareBoardFinanceReadinessTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundBoardFinanceReadinessInput> | null> {
  try {
    const request = BoardFinanceReadinessRequest.parse(JSON.parse(sampleInput));
    const { projectId, month, currency } = request;
    const refs = [request.operating, request.variance, request.liquidity].filter(ref => ref !== null);
    if (!refs.length || new Set(refs.map(ref => ref.trialRunId)).size !== refs.length) return null;
    const load = async (ref: Ref, filename: string, matches: (skill: PinnedSkillContent) => boolean) => {
      const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: ref.trialRunId });
      if (!row || row.id !== ref.trialRunId || row.actorId !== actor.userId || row.versionId !== ref.versionId ||
          row.status !== "succeeded" || row.artifacts.length !== 1) throw Error("Report source unavailable");
      const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      if (!skill || skill.versionId !== row.versionId || !matches(skill)) throw Error("Report source version mismatch");
      const [artifact] = row.artifacts;
      if (artifact?.name !== filename || artifact.objectKey !== `skill-trial-runs/${row.id}/${filename}`) throw Error("Report source artifact mismatch");
      const bytes = await deps.objects.get(artifact.objectKey);
      if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
          createHash("sha256").update(bytes).digest("hex") !== ref.sha256) throw Error("Report source bytes mismatch");
      return { sample: row.sampleInput, output: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown };
    };

    const operating = async (ref: Ref) => {
      const { sample, output } = await load(ref, "operating-forecast-draft.json", isExactOperatingForecastSourceCandidate);
      const draft = BoundOperatingForecastOutput.parse(output);
      const input = await prepareOperatingForecastTrial(deps.sources, actor, sample);
      if (!input || draft.currency !== currency || input.currency !== currency || input.source.projectId !== projectId ||
          !isDeepStrictEqual(input.source, draft.source)) throw Error("Operating context mismatch");
      const rows = draft.rows.filter(item => item.drivers.month === month && item.drivers.scenario === "base");
      const drivers = input.drivers.filter(item => item.month === month && item.scenario === "base");
      if (rows.length > 1 || drivers.length !== rows.length || (rows.length && !isDeepStrictEqual(rows[0]?.drivers, drivers[0]))) {
        throw Error("Operating period mismatch");
      }
      return { receipt: { ...ref, stableId: "S079" as const, month, currency }, resultMinorUnits: rows[0]?.operatingResultMinorUnits ?? null };
    };
    const variance = async (ref: Ref) => {
      const { sample, output } = await load(ref, "variance-draft.json", isExactVarianceAnalysisSourceCandidate);
      const draft = BoundVarianceAnalysisOutput.parse(output);
      const input = await prepareVarianceAnalysisTrial(deps.sources, actor, sample);
      if (!input || draft.currency !== currency || input.currency !== currency || draft.period !== month || input.period !== month ||
          !isDeepStrictEqual(input.sources, draft.sources) ||
          !isDeepStrictEqual(input.rows.map(row => row.sku), draft.rows.map(row => row.sku))) throw Error("Variance context mismatch");
      const requested = JSON.parse(sample) as { projectId: string };
      if (requested.projectId !== projectId) throw Error("Variance project mismatch");
      const known = draft.rows.every(row => row.status === "reconciled" && row.deltaMinor !== null);
      let largest = 0;
      for (const row of draft.rows) {
        if (row.deltaMinor !== null && Math.abs(row.deltaMinor) > Math.abs(largest)) largest = row.deltaMinor;
      }
      const delta = known ? String(largest) : null;
      return { receipt: { ...ref, stableId: "S085" as const, month, currency }, deltaMinorUnits: delta };
    };
    const liquidity = async (ref: Ref) => {
      const { sample, output } = await load(ref, "cash-flow-forecast-draft.json", isExactCashFlowForecastSourceCandidate);
      const draft = BoundCashFlowForecastOutput.parse(output);
      const input = await prepareCashFlowForecastTrial(deps.sources, actor, sample);
      if (!input || draft.currency !== currency || input.currency !== currency || input.sources.projectId !== projectId ||
          input.startDate !== draft.startDate || input.endDate !== draft.endDate ||
          !isDeepStrictEqual(input.sources, draft.sources)) throw Error("Liquidity context mismatch");
      const first = month + "-01";
      const start = new Date(first + "T00:00:00Z");
      const end = new Date(start);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      const last = end.toISOString().slice(0, 10);
      if (draft.endDate < first || draft.startDate > last) throw Error("Liquidity period mismatch");
      let minimum: bigint | null = null;
      if (draft.startDate === first && draft.endDate === last && draft.scenarios.base.complete && draft.scenarios.downside.complete &&
          draft.opening.amountMinorUnits !== null) {
        let known = true;
        minimum = BigInt(draft.opening.amountMinorUnits);
        for (const item of [...draft.scenarios.base.dates, ...draft.scenarios.downside.dates]) {
          if (item.closingBalanceMinorUnits === null) { known = false; break; }
          const balance = BigInt(item.closingBalanceMinorUnits);
          if (balance < minimum) minimum = balance;
        }
        if (!known) minimum = null;
      }
      return { receipt: { ...ref, stableId: "S081" as const, month, currency }, minimumBalanceMinorUnits: minimum?.toString() ?? null };
    };

    const [operatingDraft, varianceDraft, liquidityDraft] = await Promise.all([
      request.operating ? operating(request.operating) : null,
      request.variance ? variance(request.variance) : null,
      request.liquidity ? liquidity(request.liquidity) : null,
    ]);
    return BoundBoardFinanceReadinessInput.parse({
      syntheticOnly: true, projectId, month, currency,
      sections: { operating: operatingDraft, variance: varianceDraft, liquidity: liquidityDraft },
    });
  } catch {
    return null;
  }
}

export function boardFinanceReadinessTrialScript(input: z.infer<typeof BoundBoardFinanceReadinessInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { readiness } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/readiness.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'board-finance-readiness-draft.json'), JSON.stringify(readiness(input)));",
    "console.log('Board finance evidence prepared for human review.');",
    "```",
  ].join("\n");
}
