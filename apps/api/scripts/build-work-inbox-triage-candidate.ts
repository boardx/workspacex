import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { InboxTriageCandidateInput, InboxTriageCandidateOutput } from "@repo/contracts/inbox-triage-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-inbox-triage-candidate", import.meta.url)),
  packId: "work-inbox-triage",
  packVersion: "0.1.0",
  expectedStableIds: ["S150"],
  pendingReviewIds: ["S150"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S150",
      evalSuiteId: "S150",
      domain: "Operations & Project",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S150-inbox-triage.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "customer-support/skills/ticket-triage/SKILL.md",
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
      inputSchema: zodToJsonSchema(InboxTriageCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(InboxTriageCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "inbox-triage", version: "0.1.0", capability_id: "WX-WORK-S150", metadata: { work } };
    const instructions = [
      "# S150 synthetic inbox triage",
      "Validate synthetic thread metadata and call triageInbox(input) in scripts/triage.cjs.",
      "Preserve the distinction between known due dates, no declared dates and unknown status.",
      "Return only a review draft. Do not read mail, send communications, archive threads or assign owners.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "inbox-triage/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
