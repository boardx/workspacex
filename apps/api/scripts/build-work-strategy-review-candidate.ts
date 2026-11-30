import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StrategyReviewCandidateInput, StrategyReviewCandidateOutput } from "@repo/contracts/strategy-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-strategy-review-candidate"),
  packId: "work-strategy-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S195"],
  pendingReviewIds: ["S195"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildStrategyReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S195",
      evalSuiteId: "S195",
      domain: "Executive",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S195-strategy-review.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StrategyReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StrategyReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "strategy-review", version: "1.0.1", capability_id: "WX-WORK-S195", metadata: { work } };
    const instructions = [
      "# S195 provisional strategy review candidate",
      "Call review(input) in scripts/review.cjs with scoped synthetic strategy and optional budget and headcount material.",
      "Preserve exact source coordinates, classify explicit tradeoffs, compare stated allocation bounds only with two visible dimensions and list missing bet fields.",
      "Draft only. Do not rank options, recommend a strategy, or make a decision.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "strategy-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
