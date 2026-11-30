import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ContrastReviewInput, ContrastReviewOutput } from "@repo/contracts/contrast-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-contrast-review-candidate"),
  packId: "work-contrast-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S078"],
  pendingReviewIds: ["S078"],
};

export const buildContrastReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S078",
      evalSuiteId: "S078",
      domain: "Product & Design",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S078-accessibility-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ContrastReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ContrastReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "accessibility-review", version: "0.1.0", capability_id: "WX-WORK-S078", metadata: { work } };
    const instructions = [
      "# S078 offline contrast review",
      "Call contrast(input) in scripts/contrast.cjs to compare declared opaque sRGB pairs with the supplied thresholds.",
      "Retain observation evidence and flag missing measurements. The artifact covers only submitted color pairs.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "accessibility-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
