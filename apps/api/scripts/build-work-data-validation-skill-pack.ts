import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataValidationCandidateInput, DataValidationCandidateOutput } from "@repo/contracts/data-validation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-validation"),
  packId: "work-data-validation",
  packVersion: "0.1.0",
  expectedStableIds: ["S158"],
  passSections: ["## 第一阶段"],
};

export const buildDataValidationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S158",
      evalSuiteId: "S158",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S158-data-validation.md",
        commit: "cc982b5d4edec83a0e8209a6eda9fd1a874eff5c",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DataValidationCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataValidationCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-validation", version: "1.0.1", capability_id: "WX-WORK-S158", metadata: { work } };
    const instructions = [
      "# S158 synthetic inline-row validation candidate",
      "Validate inputs with the declared schema, then call validate(request) from scripts/validate.cjs.",
      "Apply required-cell and composite primary-key checks. Report 1-based row numbers and count every failure; cap samples at 50 per rule.",
      "Treat an empty dataset as blocked. Returned pass covers only the two supported checks.",
      "Scope is synthetic inline rows. File authorization, profile-specific rules, calculation, reconciliation and full S158 qualification remain pending.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-validation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
