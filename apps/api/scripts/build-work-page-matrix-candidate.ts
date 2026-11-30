import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PageMatrixInput, PageMatrixOutput } from "@repo/contracts/page-matrix-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-page-matrix-candidate"),
  packId: "work-page-matrix",
  packVersion: "0.1.0",
  expectedStableIds: ["S049"],
  pendingReviewIds: ["S049"],
};

export const buildPageMatrixCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S049",
      evalSuiteId: "S049",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S049-programmatic-seo.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PageMatrixInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PageMatrixOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "programmatic-seo", version: "0.1.0", capability_id: "WX-WORK-S049", metadata: { work } };
    const instructions = [
      "# S049 offline page candidate matrix",
      "Call matrix(input) in scripts/matrix.cjs to build a bounded synthetic category-location grid.",
      "Distinguish explicit exclusions, existing paths and missing evidence before human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "programmatic-seo/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
