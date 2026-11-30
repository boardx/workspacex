import {
  StrategyBudgetFixture, StrategyHeadcountFixture, StrategyReviewCandidateInput, StrategyReviewCandidateOutput, StrategyReviewFixture,
} from "@repo/contracts/strategy-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const locator = StrategyReviewCandidateInput.shape.source.omit({ artifactId: true });
const Request = z.object({
  compatibility: z.literal("S195-project-strategy-review-v1"),
  strategy: locator, budget: locator.optional(), headcount: locator.optional(),
}).strict();

export function isExactStrategyReviewCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "strategy-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "7cc7cd1c28c75c3de3b2e8f80ff1d5b6790f3600b05bca81fdfcc4b0653fa8ac";
}

/** Fixture allocations retain the original dimension-specific access check.
 * Missing or inaccessible allocations do not establish a quantitative gap. */
export async function prepareStrategyReviewTrial(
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

    const read = async (ref: z.infer<typeof locator>) => {
      const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("invalid strategy source");
      return {
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
        source: { artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
      };
    };

    const strategy = await read(request.data.strategy);
    const material = StrategyReviewFixture.parse(strategy.raw);
    const optional = async <Output extends object>(ref: z.infer<typeof locator> | undefined, schema: z.ZodType<Output>) => {
      if (!ref) return undefined;
      try {
        const snapshot = await read(ref);
        if (snapshot.source.artifactId === strategy.source.artifactId) return undefined;
        return { ...schema.parse(snapshot.raw), source: snapshot.source };
      } catch {
        return undefined;
      }
    };
    const [budget, headcount] = await Promise.all([
      optional(request.data.budget, StrategyBudgetFixture),
      optional(request.data.headcount, StrategyHeadcountFixture),
    ]);
    if (budget && headcount && budget.source.artifactId === headcount.source.artifactId) return null;
    return StrategyReviewCandidateInput.parse({
      syntheticOnly: true, strategy: material, source: strategy.source,
      ...(budget ? { budget } : {}), ...(headcount ? { headcount } : {}),
    });
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareStrategyReviewTrial>>>;
const draftFile = "strategy-review-draft.json";

export function strategyReviewTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify(review(input)));`,
    "console.log('Confidential strategy review draft saved.');",
    "```",
  ].join("\n");
}

export function matchesStrategyReviewDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const output = StrategyReviewCandidateOutput.parse(
      JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")),
    );
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    const { strategy, source, budget, headcount } = prepared;
    if (!output.ok || !same(output.source, source) || !same(output.horizon, strategy.horizon) ||
        !same(output.allocations.budget, budget?.source) || !same(output.allocations.headcount, headcount?.source)) return false;

    type Allocation = Prepared["budget"] | Prepared["headcount"];
    const total = (allocation: Allocation) => allocation?.rows.reduce((sum, row) => sum + row.quantity, 0) ?? 0;
    const quantity = (allocation: Allocation, priorityId: string) =>
      allocation?.rows.find(row => row.priorityId === priorityId)?.quantity ?? 0;
    const visibleShare = (allocation: Allocation, priorityId: string) => {
      const sum = total(allocation);
      return sum === 0 ? "not-visible" : quantity(allocation, priorityId) / sum;
    };
    const budgetTotal = total(budget);
    const headcountTotal = total(headcount);
    if (strategy.horizon.start >= strategy.horizon.end ||
        new Set(strategy.priorities.map(item => item.priorityId)).size !== strategy.priorities.length ||
        new Set(strategy.bets.map(item => item.betId)).size !== strategy.bets.length ||
        [budget, headcount].some(allocation => allocation &&
          new Set(allocation.rows.map(row => row.priorityId)).size !== allocation.rows.length)) return false;

    const compared = strategy.priorities.map(priority => {
      const { priorityId, minimumShareBps } = priority;
      let gap = "cannot-assess";
      if (budgetTotal && headcountTotal && minimumShareBps !== null) {
        const budgetBelow = quantity(budget, priorityId) * 10_000 < minimumShareBps * budgetTotal;
        const headcountBelow = quantity(headcount, priorityId) * 10_000 < minimumShareBps * headcountTotal;
        if (budgetBelow === headcountBelow) gap = budgetBelow ? "under-resourced" : "aligned";
      }
      return { ...priority, budgetShare: visibleShare(budget, priorityId), headcountShare: visibleShare(headcount, priorityId), gap };
    });
    const undeclared = [...new Set([...(budget?.rows ?? []), ...(headcount?.rows ?? [])].map(row => row.priorityId))]
      .filter(id => !strategy.priorities.some(priority => priority.priorityId === id) &&
        (quantity(budget, id) > 0 || quantity(headcount, id) > 0))
      .map(priorityId => ({ priorityId, budgetShare: visibleShare(budget, priorityId), headcountShare: visibleShare(headcount, priorityId) }));
    const { diagnosis, guidingPolicy, coherentActions, explicitTradeoffs } = strategy.kernel;
    const part = (anchor: string | null) => ({ state: anchor ? "present" : "missing", anchor });
    const kernel = {
      diagnosis: part(diagnosis),
      guidingPolicy: {
        ...part(guidingPolicy), state: guidingPolicy && !explicitTradeoffs.length ? "weak" : part(guidingPolicy).state,
        explicitTradeoffs,
      },
      coherentActions: part(coherentActions),
    };
    const bets = strategy.bets.map(({ betId, ...fields }) => ({
      betId, missing: Object.entries(fields).filter(([, value]) => value === null).map(([key]) => key),
    }));
    return same(output.statedVsRevealed, compared) && same(output.undeclaredAllocation, undeclared) &&
      same(output.kernel, kernel) && same(output.betHygiene, bets);
  } catch {
    return false;
  }
}
