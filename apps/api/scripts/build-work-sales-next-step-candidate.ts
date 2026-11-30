import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SalesNextStepCandidateInput, SalesNextStepCandidateOutput } from "@repo/contracts/sales-next-step-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sales-next-step-candidate"),
  packId: "work-sales-next-step",
  packVersion: "0.1.0",
  expectedStableIds: ["S028"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildSalesNextStepCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S028",
      evalSuiteId: "S028",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S028-sales-call-summary.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SalesNextStepCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SalesNextStepCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sales-call-summary", version: "1.0.1", capability_id: "WX-WORK-S028", metadata: { work } };
    const instructions = [
      "# S028 synthetic call next-step check",
      "Validate the structured synthetic fixture and call adjudicate(input) in scripts/next-step.cjs.",
      "Use only fixture annotations that reference a matching verbatim quote and speaker side. A dated mutual result requires the same literal date on both sides.",
      "This method does not infer agreement from free text, verify speaker identity, create CRM proposals, or draft outbound contact.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sales-call-summary/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
