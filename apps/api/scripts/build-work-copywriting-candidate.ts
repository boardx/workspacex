import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CopywritingCandidateInput, CopywritingCandidateOutput } from "@repo/contracts/copywriting-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-copywriting-candidate", import.meta.url)),
  packId: "work-copywriting",
  packVersion: "0.1.0",
  expectedStableIds: ["S044"],
  pendingReviewIds: ["S044"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S044",
      evalSuiteId: "S044",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S044-copywriting.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/copywriting/SKILL.md",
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
      inputSchema: zodToJsonSchema(CopywritingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CopywritingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "copywriting", version: "0.1.0", capability_id: "WX-WORK-S044", metadata: { work } };
    const instructions = [
      "# S044 synthetic product copy",
      "Validate bounded synthetic excerpt fixtures and call draftProductCopy(input) in scripts/assemble.cjs.",
      "Keep fixed copy roles, source fragments, character limits and required disclosure visible.",
      "Return a human review draft only. Do not interpret legal disclosure obligations, publish, schedule or contact a provider.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "copywriting/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
