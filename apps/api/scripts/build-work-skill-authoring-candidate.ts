import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SkillAuthoringInput, SkillAuthoringOutput } from "@repo/contracts/skill-authoring-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-skill-authoring-candidate"),
  packId: "work-skill-authoring",
  packVersion: "0.1.0",
  expectedStableIds: ["S182"],
  pendingReviewIds: ["S182"],
};

export const buildSkillAuthoringCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S182",
      evalSuiteId: "S182",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S182-skill-authoring.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SkillAuthoringInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SkillAuthoringOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "skill-authoring", version: "0.1.0", capability_id: "WX-WORK-S182", metadata: { work } };
    const instructions = [
      "# S182 offline Skill specification review",
      "Call review(input) in scripts/review.cjs to inspect a structured synthetic Skill proposal.",
      "Return the proposed contract and missing review checks. The method never executes the proposed Skill or its checks.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "skill-authoring/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
