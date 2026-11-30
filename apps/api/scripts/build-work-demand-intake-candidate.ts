import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DemandIntakeCandidateInput, DemandIntakeCandidateOutput } from "@repo/contracts/demand-intake-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-demand-intake-candidate", import.meta.url)),
  packId: "work-demand-intake",
  packVersion: "0.1.0",
  expectedStableIds: ["S120"],
  pendingReviewIds: ["S120"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S120",
      evalSuiteId: "S120",
      domain: "Legal & Compliance",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S120-demand-intake.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/claude-for-legal",
        path: "litigation-legal/skills/demand-intake/SKILL.md",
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
      inputSchema: zodToJsonSchema(DemandIntakeCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DemandIntakeCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "demand-intake", version: "0.1.0", capability_id: "WX-WORK-S120", metadata: { work } };
    const instructions = [
      "# S120 synthetic administrative demand intake",
      "Validate bounded synthetic intake fixtures and call reviewDemandPacket(input) in scripts/review.cjs.",
      "Review packet scope, policy prerequisites and supplied date metadata only.",
      "Do not interpret obligations or compute legal deadlines, respond, contact anyone or register a matter.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "demand-intake/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
