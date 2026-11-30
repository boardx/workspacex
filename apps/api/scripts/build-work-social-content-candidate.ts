import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SocialContentCandidateInput, SocialContentCandidateOutput } from "@repo/contracts/social-content-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-social-content-candidate", import.meta.url)),
  packId: "work-social-content",
  packVersion: "0.1.0",
  expectedStableIds: ["S053"],
  pendingReviewIds: ["S053"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S053",
      evalSuiteId: "S053",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S053-social-content.md",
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
      inputSchema: zodToJsonSchema(SocialContentCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SocialContentCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "social-content", version: "0.1.0", capability_id: "WX-WORK-S053", metadata: { work } };
    const instructions = [
      "# S053 synthetic social content variants",
      "Validate bounded synthetic excerpt fixtures and call assembleSocialDrafts(input) in scripts/assemble.cjs.",
      "Keep required quotes verbatim, preserve source coordinates and hold oversize variants.",
      "Return drafts for human review only. Do not publish, schedule or contact a platform.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "social-content/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
