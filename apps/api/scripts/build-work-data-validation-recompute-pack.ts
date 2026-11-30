import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataValidationRecomputeInput, DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-validation-recompute"),
  packId: "work-data-validation",
  packVersion: "0.2.0",
  expectedStableIds: ["S158"],
  passSections: ["## 第一阶段"],
};

export const buildDataValidationRecompute = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(DataValidationRecomputeInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataValidationRecomputeOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-validation", version: "2.0.0", capability_id: "WX-WORK-S158", metadata: { work } };
    const instructions = [
      "# S158 synthetic independent sum recomputation candidate",
      "Validate input against the declared schema, then call recompute(request) from scripts/recompute.cjs.",
      "The input is a synthetic definition fixture and a frozen observation snapshot. The observation hash is SHA-256 of JSON.stringify([ref, unit, window, rows]).",
      "Treat missing, inaccessible, incompatible, or altered evidence as unverifiable. The difference is claimed minus recomputed.",
      "The snapshot hash detects changed bytes against the supplied digest. It grants no authorization and supplies no evidence of provenance. Native definition and observation authorization remain pending.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-validation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
