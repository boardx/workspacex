import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BusinessScorecardCandidateInput, BusinessScorecardCandidateOutput } from "@repo/contracts/business-scorecard-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-business-scorecard-candidate"),
  packId: "work-business-scorecard",
  packVersion: "0.1.0",
  expectedStableIds: ["S155"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildBusinessScorecardCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S155",
      evalSuiteId: "S155",
      domain: "Operations & Project",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S155-business-review.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BusinessScorecardCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BusinessScorecardCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "business-review", version: "1.0.1", capability_id: "WX-WORK-S155", metadata: { work } };
    const instructions = [
      "# S155 synthetic target scorecard",
      "Validate the structured synthetic fixture and call scorecard(input) in scripts/scorecard.cjs.",
      "Align definition and observation window, compare the initial target, and report absent actuals or absent materiality settings explicitly.",
      "Use integer synthetic metric observations and target-only comparisons. This does not fetch or authorize real records, explain causes, propose decisions, or distribute a review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "business-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
