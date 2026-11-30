import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AiVendorReviewCandidateInput, AiVendorReviewCandidateOutput } from "@repo/contracts/ai-vendor-review-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-ai-vendor-review-candidate", import.meta.url)),
  packId: "work-ai-vendor-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S126"],
  pendingReviewIds: ["S126"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S126",
      evalSuiteId: "S126",
      domain: "Legal & Compliance",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S126-ai-vendor-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/claude-for-legal",
        path: "ai-governance-legal/skills/vendor-ai-review/SKILL.md",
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
      inputSchema: zodToJsonSchema(AiVendorReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AiVendorReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ai-vendor-review", version: "0.1.0", capability_id: "WX-WORK-S126", metadata: { work } };
    const instructions = [
      "# S126 synthetic AI vendor evidence review",
      "Validate synthetic fixtures and call reviewVendorEvidence(input) in scripts/review.cjs.",
      "Compare scoped document declarations against versioned fixture criteria.",
      "Return documentary evidence observations only. Do not interpret agreements, approve vendors or contact outside parties.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ai-vendor-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
