import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundBudgetPlanningInput, BoundBudgetPlanningOutput } from "@repo/contracts/budget-planning-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-budget-planning-source-candidate"),
  packId: "work-budget-planning",
  packVersion: "0.2.0",
  expectedStableIds: ["S080"],
  pendingReviewIds: ["S080"],
};

export const buildBoundBudgetPlanningCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(BoundBudgetPlanningInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundBudgetPlanningOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "budget-planning", version: "0.2.0", capability_id: "WX-WORK-S080", metadata: { work } };
    const instructions = [
      "# S080 budget allocation draft",
      "The trial worker passes current authorized cap and allocation artifacts to scripts/plan.cjs.",
      "Retain cap and allocation evidence, compute known subtotals, and show where missing inputs prevent cap validation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "budget-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
