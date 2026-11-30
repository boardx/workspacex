import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SkillQaCandidateInput, SkillQaCandidateOutput } from "@repo/contracts/skill-qa-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-skill-qa-candidate", import.meta.url)),
  packId: "work-skill-qa",
  packVersion: "0.1.0",
  expectedStableIds: ["S183"],
  pendingReviewIds: ["S183"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S183",
      evalSuiteId: "S183",
      domain: "Engineering & IT",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S183-skill-qa.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/skills",
        path: "skills/skill-creator/SKILL.md",
        commit: "e4bb5d960d87126ff3b3a8af1a104b7db67560ba",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "wshobson/agents",
        path: "plugins/javascript-typescript/skills/javascript-testing-patterns/SKILL.md",
        commit: "c96b5f6552dba32e4492307493ee613581430715",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SkillQaCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SkillQaCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "skill-qa", version: "0.1.0", capability_id: "WX-WORK-S183", metadata: { work } };
    const instructions = [
      "# S183 development evidence matrix",
      "Validate bounded synthetic test cases and receipts, then call reviewSkillQa(input) in scripts/review.cjs.",
      "Compare only exact versioned evidence, report missing coverage and distinguish skips and runner errors.",
      "The candidate never runs submitted code or changes qualification state. The output is for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "skill-qa/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
