import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PipelineStageReviewCandidateInput, PipelineStageReviewCandidateOutput } from "@repo/contracts/pipeline-stage-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-pipeline-stage-review-candidate"),
  packId: "work-pipeline-stage-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S030"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildPipelineStageReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S030",
      evalSuiteId: "S030",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S030-pipeline-review.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PipelineStageReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PipelineStageReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "pipeline-review", version: "1.0.1", capability_id: "WX-WORK-S030", metadata: { work } };
    const instructions = [
      "# S030 synthetic stage evidence review",
      "Validate the structured synthetic fixture and call review(input) in scripts/review.cjs.",
      "Compare fixture stage transitions against dated evidence for departed stages. List earlier-stage requirements still missing evidence.",
      "Evidence is caller-declared synthetic data. This slice does not calculate sales forecasts, infer risk or stage changes, contact anyone, or access a CRM.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "pipeline-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
