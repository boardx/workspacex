import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { WorkforceCostInput, WorkforceCostOutput } from "@repo/contracts/workforce-cost-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-workforce-cost-candidate"),
  packId: "work-workforce-cost",
  packVersion: "0.1.0",
  expectedStableIds: ["S138"],
  pendingReviewIds: ["S138"],
};

export const buildWorkforceCostCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S138",
      evalSuiteId: "S138",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S138-workforce-economics.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(WorkforceCostInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(WorkforceCostOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "workforce-economics", version: "0.1.0", capability_id: "WX-WORK-S138", metadata: { work } };
    const instructions = [
      "# S138 offline aggregate workforce cost comparison",
      "Call compare(input) in scripts/compare.cjs to sum synthetic scenario costs in one currency.",
      "Report variance against the supplied cost cap and keep missing inputs distinct.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "workforce-economics/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
