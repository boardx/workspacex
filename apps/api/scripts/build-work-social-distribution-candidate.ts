import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SocialDistributionCandidateInput, SocialDistributionCandidateOutput } from "@repo/contracts/social-distribution-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-social-distribution-candidate", import.meta.url)),
  packId: "work-social-distribution",
  packVersion: "0.1.0",
  expectedStableIds: ["S054"],
  pendingReviewIds: ["S054"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S054",
      evalSuiteId: "S054",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S054-social-distribution.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/social/SKILL.md",
        commit: "2bf95edb4ebd37198ab7fd18b99ba95c2145ec64",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "AgriciDaniel/claude-seo",
        path: "skills/seo-content/SKILL.md",
        commit: "5d7d85ef32ade08dd4265cb678af8357ca6e6098",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SocialDistributionCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SocialDistributionCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "social-distribution", version: "0.1.0", capability_id: "WX-WORK-S054", metadata: { work } };
    const instructions = [
      "# S054 synthetic distribution review",
      "Validate bounded synthetic variants and review fixtures and call prepareDistributionReview(input) in scripts/prepare.cjs.",
      "Check content digest, channel budget and exact review records without issuing any approval.",
      "Return a human review packet only. Never publish, schedule or contact providers.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "social-distribution/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
