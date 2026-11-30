import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AdCreativeCandidateInput, AdCreativeCandidateOutput } from "@repo/contracts/ad-creative-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-ad-creative-candidate", import.meta.url)),
  packId: "work-ad-creative",
  packVersion: "0.1.0",
  expectedStableIds: ["S057"],
  pendingReviewIds: ["S057"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S057",
      evalSuiteId: "S057",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S057-ad-creative.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/ad-creative/SKILL.md",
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
      inputSchema: zodToJsonSchema(AdCreativeCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AdCreativeCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ad-creative", version: "0.1.0", capability_id: "WX-WORK-S057", metadata: { work } };
    const instructions = [
      "# S057 synthetic creative comparison",
      "Validate bounded synthetic excerpt fixtures and call assembleCreativeComparison(input) in scripts/assemble.cjs.",
      "Hold any alternative that changes fixed slots, lacks an effective difference or exceeds a declared placement budget.",
      "Return a human review draft only. Do not contact a provider, create a campaign, choose an audience or run an experiment.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ad-creative/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
