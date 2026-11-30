import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AccountHealthCandidateInput, AccountHealthCandidateOutput } from "@repo/contracts/account-health-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-account-health-candidate", import.meta.url)),
  packId: "work-account-health",
  packVersion: "0.1.0",
  expectedStableIds: ["S035"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S035",
      evalSuiteId: "S035",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S035-customer-health.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AccountHealthCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AccountHealthCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "customer-health", version: "1.0.1", capability_id: "WX-WORK-S035", metadata: { work } };
    const instructions = [
      "# S035 synthetic account health review",
      "Validate synthetic records and call reviewAccountHealth(input) in scripts/review.cjs.",
      "Check engagement, milestone and support evidence separately before applying the ordered health rules.",
      "Return a review worksheet. Do not route, assign or contact organizations or write CRM.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "customer-health/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
