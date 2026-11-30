import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CompetitiveAnalysisCandidateInput, CompetitiveAnalysisCandidateOutput } from "@repo/contracts/competitive-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-competitive-analysis-candidate"),
  packId: "work-competitive-analysis",
  packVersion: "0.1.0",
  expectedStableIds: ["S008"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildCompetitiveAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S008",
      evalSuiteId: "S008",
      domain: "Shared",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S008-competitive-analysis.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CompetitiveAnalysisCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CompetitiveAnalysisCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "competitive-analysis", version: "1.0.1", capability_id: "WX-WORK-S008", metadata: { work } };
    const instructions = [
      "# S008 bounded competitive evidence matrix",
      "Call matrix(input) in scripts/matrix.cjs for a structured synthetic comparison worksheet with explicit basis.",
      "Distinguish fresh, stale, absent and conflicting observations. Exclude other market or edition evidence.",
      "Provisional matrix only. No live research, publication, competitor ranking, or recommendation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "competitive-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
