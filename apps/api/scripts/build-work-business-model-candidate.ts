import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BusinessModelCandidateInput, BusinessModelCandidateOutput } from "@repo/contracts/business-model-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-business-model-candidate"),
  packId: "work-business-model",
  packVersion: "0.1.0",
  expectedStableIds: ["S199"],
  pendingReviewIds: ["S199"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildBusinessModelCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S199",
      evalSuiteId: "S199",
      domain: "Executive",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S199-business-model-analysis.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BusinessModelCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BusinessModelCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "business-model-analysis", version: "1.0.1", capability_id: "WX-WORK-S199", metadata: { work } };
    const instructions = [
      "# S199 bounded business model decomposition",
      "Call decompose(input) in scripts/decompose.cjs for a structured synthetic nine-element canvas.",
      "Treat supplied statements as stated even when a reference is provided. Report absent elements and unmapped references.",
      "Provisional confidential worksheet only. No finance read, unit economics, accounting judgment, or business recommendation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "business-model-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
