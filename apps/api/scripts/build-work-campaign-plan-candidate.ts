import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CampaignPlanInput, CampaignPlanOutput } from "@repo/contracts/campaign-plan-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-campaign-plan-candidate"),
  packId: "work-campaign-plan",
  packVersion: "0.1.0",
  expectedStableIds: ["S041"],
  pendingReviewIds: ["S041"],
};

export const buildCampaignPlanCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S041",
      evalSuiteId: "S041",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S041-campaign-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CampaignPlanInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CampaignPlanOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "campaign-planning", version: "0.1.0", capability_id: "WX-WORK-S041", metadata: { work } };
    const instructions = [
      "# S041 offline campaign phase plan",
      "Call plan(input) in scripts/plan.cjs to compute campaign phase windows and the known budget floor from synthetic data.",
      "Report target overflow and missing estimates in the draft. Execution, scheduling and external communication are out of scope.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "campaign-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
