import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ContentCreationCandidateInput, ContentCreationCandidateOutput } from "@repo/contracts/content-creation-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-content-creation-candidate", import.meta.url)),
  packId: "work-content-creation",
  packVersion: "0.1.0",
  expectedStableIds: ["S043"],
  pendingReviewIds: ["S043"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S043",
      evalSuiteId: "S043",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S043-content-creation.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/content-strategy/SKILL.md",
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
      inputSchema: zodToJsonSchema(ContentCreationCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ContentCreationCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "content-creation", version: "0.1.0", capability_id: "WX-WORK-S043", metadata: { work } };
    const instructions = [
      "# S043 synthetic long-form draft",
      "Validate bounded synthetic outline and source fixtures and call assembleContentDraft(input) in scripts/assemble.cjs.",
      "Keep evidence coverage, source excerpts and section gaps separate.",
      "Return a human review draft only. Do not generate unsupported claims, publish, schedule or contact a provider.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "content-creation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
