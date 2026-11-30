import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PostMergerIntegrationCandidateInput, PostMergerIntegrationCandidateOutput } from "@repo/contracts/post-merger-integration-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-post-merger-integration-candidate", import.meta.url)),
  packId: "work-post-merger-integration",
  packVersion: "0.1.0",
  expectedStableIds: ["S123"],
  pendingReviewIds: ["S123"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S123",
      evalSuiteId: "S123",
      domain: "Legal & Compliance",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S123-post-merger-integration.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/claude-for-legal",
        path: "corporate-legal/skills/integration-management/SKILL.md",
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
      inputSchema: zodToJsonSchema(PostMergerIntegrationCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PostMergerIntegrationCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "post-merger-integration", version: "0.1.0", capability_id: "WX-WORK-S123", metadata: { work } };
    const instructions = [
      "# S123 synthetic integration dependency review",
      "Validate synthetic fixtures and call planIntegrationReview(input) in scripts/review.cjs.",
      "Check exact source coordinates and respect predecessor holds.",
      "Return a review draft only. Do not determine legal readiness, perform assignments or contact outside parties.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "post-merger-integration/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
