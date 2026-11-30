import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { VendorReviewCandidateInput, VendorReviewCandidateOutput } from "@repo/contracts/vendor-review-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-vendor-review-candidate", import.meta.url)),
  packId: "work-vendor-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S146"],
  pendingReviewIds: ["S146"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S146",
      evalSuiteId: "S146",
      domain: "Operations & Project",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S146-vendor-review.md",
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
      inputSchema: zodToJsonSchema(VendorReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(VendorReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "vendor-review", version: "0.1.0", capability_id: "WX-WORK-S146", metadata: { work } };
    const instructions = [
      "# S146 synthetic vendor evidence comparison",
      "Validate the bounded synthetic fixture and call compareVendorEvidence(input) in scripts/compare.cjs.",
      "Compare per-criterion declared evidence. Surface missing, stale, inconsistent and conflicting readings.",
      "Return a review draft without vendor selection, procurement state changes or communications.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "vendor-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
