import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RunbookAuthoringCandidateInput, RunbookAuthoringCandidateOutput } from "@repo/contracts/runbook-authoring-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-runbook-authoring-candidate", import.meta.url)),
  packId: "work-runbook-authoring",
  packVersion: "0.1.0",
  expectedStableIds: ["S149"],
  pendingReviewIds: ["S149"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S149",
      evalSuiteId: "S149",
      domain: "Operations & Project",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S149-runbook-authoring.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "operations/skills/process-optimization/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "n8n-io/n8n",
        path: "packages/nodes-base/nodes/CompareDatasets/CompareDatasets.node.ts",
        commit: "3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43",
        license: "Sustainable Use License",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RunbookAuthoringCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RunbookAuthoringCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "runbook-authoring", version: "0.1.0", capability_id: "WX-WORK-S149", metadata: { work } };
    const instructions = [
      "# S149 synthetic document handoff runbook",
      "Validate an offline synthetic fixture and call authorRunbook(input) in scripts/author.cjs.",
      "Keep prerequisite and reviewer gaps visible and require final human review of every step.",
      "Author a document only. Never run commands, schedule work, modify resources or send messages.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "runbook-authoring/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
