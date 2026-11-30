import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DueDiligenceCandidateInput, DueDiligenceCandidateOutput } from "@repo/contracts/due-diligence-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-due-diligence-candidate", import.meta.url)),
  packId: "work-due-diligence",
  packVersion: "0.1.0",
  expectedStableIds: ["S121"],
  pendingReviewIds: ["S121"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S121",
      evalSuiteId: "S121",
      domain: "Legal & Compliance",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S121-due-diligence.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/claude-for-legal",
        path: "corporate-legal/skills/diligence-issue-extraction/SKILL.md",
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
      inputSchema: zodToJsonSchema(DueDiligenceCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DueDiligenceCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "due-diligence", version: "0.1.0", capability_id: "WX-WORK-S121", metadata: { work } };
    const instructions = [
      "# S121 synthetic diligence packet coverage",
      "Validate synthetic fixtures and call reviewDiligencePacket(input) in scripts/review.cjs.",
      "Classify exact documentary coverage by registered review area.",
      "Return a review worksheet. Do not determine legal merit, investment suitability or transaction approval.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "due-diligence/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
