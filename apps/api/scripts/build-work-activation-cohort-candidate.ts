import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ActivationCohortCandidateInput, ActivationCohortCandidateOutput } from "@repo/contracts/activation-cohort-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-activation-cohort-candidate"),
  packId: "work-activation-cohort",
  packVersion: "0.1.0",
  expectedStableIds: ["S074"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildActivationCohortCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S074",
      evalSuiteId: "S074",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S074-user-activation.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ActivationCohortCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ActivationCohortCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "user-activation", version: "1.0.1", capability_id: "WX-WORK-S074", metadata: { work } };
    const instructions = [
      "# S074 synthetic activation cohort coverage",
      "Validate the structured synthetic fixture and call coverage(input) in scripts/cohort.cjs.",
      "Use UTC calendar dates and a half-open activation window. Exclude censored subjects from the denominator and report possibly biased consent coverage.",
      "Return aggregate counts for one frozen synthetic candidate only. This does not evaluate retention, analyze personal data, or select an activation definition.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "user-activation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
