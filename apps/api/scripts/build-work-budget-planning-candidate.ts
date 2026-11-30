import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BudgetPlanningInput, BudgetPlanningOutput } from "@repo/contracts/budget-planning-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-budget-planning-candidate"),
  packId: "work-budget-planning",
  packVersion: "0.1.0",
  expectedStableIds: ["S080"],
  pendingReviewIds: ["S080"],
};

export const buildBudgetPlanningCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S080",
      evalSuiteId: "S080",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S080-budget-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BudgetPlanningInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BudgetPlanningOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "budget-planning", version: "0.1.0", capability_id: "WX-WORK-S080", metadata: { work } };
    const instructions = [
      "# S080 budget allocation draft",
      "Call plan(input) in scripts/plan.cjs for one synthetic allocation plan in a single period and currency.",
      "Retain cap and allocation evidence, compute known subtotals, and show where missing inputs prevent cap validation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "budget-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
