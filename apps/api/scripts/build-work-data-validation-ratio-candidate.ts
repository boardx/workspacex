import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataValidationRatioCandidateInput, DataValidationRatioCandidateOutput } from "@repo/contracts/data-validation-ratio-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-data-validation-ratio-candidate", import.meta.url)),
  packId: "work-data-validation-ratio",
  packVersion: "0.1.0",
  expectedStableIds: ["S158"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S158",
      evalSuiteId: "S158",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S158-data-validation.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "data/skills/validate-data/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "unionai-oss/pandera",
        path: "pandera/errors.py",
        commit: "6e23433b4f010fdadc2e11b6229a43afd792abed",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DataValidationRatioCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataValidationRatioCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-validation", version: "4.0.0", capability_id: "WX-WORK-S158", metadata: { work } };
    const instructions = [
      "# S158 synthetic ratio recomputation",
      "Validate the bounded synthetic fixture, then call recomputeRatio(input) in scripts/recompute.cjs.",
      "Independently recompute counts and ratio from raw observations. Compare the claimed figures while preserving the source and the exact metric and window.",
      "Treat mismatches and unknowns as blocked. The candidate does not grant access, qualify the metric, or release any dashboard.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-validation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
