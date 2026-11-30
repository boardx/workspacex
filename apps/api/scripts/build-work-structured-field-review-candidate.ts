import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StructuredFieldReviewInput, StructuredFieldReviewOutput } from "@repo/contracts/structured-field-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-structured-field-review-candidate"),
  packId: "work-structured-field-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S050"],
  pendingReviewIds: ["S050"],
};

export const buildStructuredFieldReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S050",
      evalSuiteId: "S050",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S050-schema-optimization.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StructuredFieldReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StructuredFieldReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "schema-optimization", version: "0.1.0", capability_id: "WX-WORK-S050", metadata: { work } };
    const instructions = [
      "# S050 offline structured field review",
      "Call review(input) in scripts/review.cjs for a static synthetic declaration and observation comparison.",
      "Distinguish missing, empty, wrongly typed and undeclared fields in a human review draft.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "schema-optimization/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
