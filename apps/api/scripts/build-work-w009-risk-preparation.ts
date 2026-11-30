import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { W009RiskPreparationInput, W009RiskPreparationOutput } from "@repo/contracts/w009-risk-preparation";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-w009-risk-preparation"),
  packId: "work-w009-risk-preparation",
  packVersion: "0.1.0",
  expectedStableIds: ["S010"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildSourceW009RiskPreparationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S010",
      evalSuiteId: "S010",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S010-risk-assessment.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(W009RiskPreparationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(W009RiskPreparationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "risk-assessment", version: "2.0.0", capability_id: "WX-WORK-S010", metadata: { work } };
    const instructions = [
      "# W009 synthetic risk evidence preparation",
      "Call prepare(input) in scripts/prepare.cjs only with the worker-bound budget receipt and project evidence.",
      "Keep risk unknown. Unreviewed observations cannot replace the required inline S171 report.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "risk-assessment/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
