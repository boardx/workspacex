import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CustomerFactsCandidateInput, CustomerFactsCandidateOutput } from "@repo/contracts/customer-facts-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-customer-facts-candidate", import.meta.url)),
  packId: "work-customer-facts",
  packVersion: "0.1.0",
  expectedStableIds: ["S021"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S021",
      evalSuiteId: "S021",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S021-customer-intelligence.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CustomerFactsCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CustomerFactsCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "customer-intelligence", version: "1.0.1", capability_id: "WX-WORK-S021", metadata: { work } };
    const instructions = [
      "# S021 synthetic company fact coverage",
      "Validate synthetic records and call reviewCustomerFacts(input) in scripts/review.cjs.",
      "Use only same-entity full-text observations for facts, preserve disagreements and collapse duplicate source groups.",
      "Return a review draft. Do not independently research or contact real entities, or write to CRM.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "customer-intelligence/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
