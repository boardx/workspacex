import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ExperimentSizeCandidateInput, ExperimentSizeCandidateOutput } from "@repo/contracts/experiment-size-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-experiment-size-candidate"),
  packId: "work-experiment-size",
  packVersion: "0.1.0",
  expectedStableIds: ["S071"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildExperimentSizeCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S071",
      evalSuiteId: "S071",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S071-experiment-design.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ExperimentSizeCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ExperimentSizeCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "experiment-design", version: "1.0.1", capability_id: "WX-WORK-S071", metadata: { work } };
    const instructions = [
      "# S071 synthetic two-proportion experiment sizing",
      "Validate the structured synthetic fixture and call size(input) in scripts/size.cjs.",
      "Calculate equal-arm sample size and whole-week duration at two-sided alpha 0.05 and power 0.8. Surface dilution and infeasibility without changing those parameters.",
      "This is a synthetic sizing preview. It does not preregister hypotheses, choose experiment parameters, or assign subjects.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "experiment-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
