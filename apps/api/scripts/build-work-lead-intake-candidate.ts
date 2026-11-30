import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { LeadIntakeCandidateInput, LeadIntakeCandidateOutput } from "@repo/contracts/lead-intake-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-lead-intake-candidate", import.meta.url)),
  packId: "work-lead-intake",
  packVersion: "0.1.0",
  expectedStableIds: ["S025"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S025",
      evalSuiteId: "S025",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S025-lead-triage.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(LeadIntakeCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(LeadIntakeCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "lead-triage", version: "1.0.1", capability_id: "WX-WORK-S025", metadata: { work } };
    const instructions = [
      "# S025 synthetic organizational lead review",
      "Validate synthetic records and call reviewLeadIntake(input) in scripts/review.cjs.",
      "Keep fit and intent independent and hold ambiguous organization records.",
      "Return a review worksheet. Do not route, assign or contact organizations or write CRM.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "lead-triage/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
