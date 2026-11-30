import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ScenarioAnalysisCandidateInput, ScenarioAnalysisCandidateOutput } from "@repo/contracts/scenario-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-scenario-analysis-candidate"),
  packId: "work-scenario-analysis",
  packVersion: "0.1.0",
  expectedStableIds: ["S013"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildScenarioAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S013",
      evalSuiteId: "S013",
      domain: "Shared",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S013-scenario-analysis.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ScenarioAnalysisCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ScenarioAnalysisCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "scenario-analysis", version: "1.0.1", capability_id: "WX-WORK-S013", metadata: { work } };
    const instructions = [
      "# S013 bounded two-axis scenario candidate",
      "Call scenarios(input) in scripts/scenarios.cjs for one synthetic baseline and two explicit hypothetical axes.",
      "Compute four additive sensitivity cases using the supplied deltas and preserve exact signposts and source coordinates.",
      "No probabilities, recommendation, forecast, or independent verification of the source assumptions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "scenario-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
