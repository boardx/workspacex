import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ClosingChecklistCandidateInput, ClosingChecklistCandidateOutput } from "@repo/contracts/closing-checklist-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-closing-checklist-candidate", import.meta.url)),
  packId: "work-closing-checklist",
  packVersion: "0.1.0",
  expectedStableIds: ["S122"],
  pendingReviewIds: ["S122"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S122",
      evalSuiteId: "S122",
      domain: "Legal & Compliance",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S122-closing-checklist.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/claude-for-legal",
        path: "corporate-legal/skills/closing-checklist/SKILL.md",
        commit: "4a6c651889c97cc9140580363c73e0eb17379c2b",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "evolsb/claude-legal-skill",
        path: "skill.md",
        commit: "bca0d2e9d5ec81298ddfbfde78fa4f38fb4589b0",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ClosingChecklistCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ClosingChecklistCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "closing-checklist", version: "0.1.0", capability_id: "WX-WORK-S122", metadata: { work } };
    const instructions = [
      "# S122 synthetic closing document checklist",
      "Validate synthetic fixtures and call reviewClosingDocuments(input) in scripts/review.cjs.",
      "Check exact declared document receipts and keep required gaps visible.",
      "Do not determine legal or transaction readiness, close a transaction or contact outside parties.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "closing-checklist/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
