import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundDatasetCleanupInput, BoundDatasetCleanupOutput } from "@repo/contracts/dataset-cleanup-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-dataset-cleanup-source-candidate"),
  packId: "work-dataset-cleanup",
  packVersion: "0.2.0",
  expectedStableIds: ["S159"],
  pendingReviewIds: ["S159"],
};

export const buildBoundDatasetCleanupCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S159",
      evalSuiteId: "S159",
      domain: "Data",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S159-data-cleaning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundDatasetCleanupInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundDatasetCleanupOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-cleaning", version: "0.2.0", capability_id: "WX-WORK-S159", metadata: { work } };
    const instructions = [
      "# S159 non-destructive cleanup preview",
      "The worker supplies the authorized current source dataset and ruleset to scripts/preview.cjs.",
      "Retain original cells and source coordinates. Treat missing values and rejected types distinctly.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-cleaning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
