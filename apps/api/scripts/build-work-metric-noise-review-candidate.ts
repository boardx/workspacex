import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MetricNoiseReviewCandidateInput, MetricNoiseReviewCandidateOutput } from "@repo/contracts/metric-noise-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-metric-noise-review-candidate"),
  packId: "work-metric-noise-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S072"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildMetricNoiseReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S072",
      evalSuiteId: "S072",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S072-metrics-review.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MetricNoiseReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MetricNoiseReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "metrics-review", version: "1.0.1", capability_id: "WX-WORK-S072", metadata: { work } };
    const instructions = [
      "# S072 synthetic rate noise review",
      "Validate the structured synthetic fixture and call review(input) in scripts/review.cjs.",
      "Require a matching declared definition, aligned period shapes, and adequate denominator before comparing a rate with a median and MAD noise band.",
      "This is an aggregate synthetic preview. It does not validate a production metric definition, infer causal impact, or certify experiment readiness.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "metrics-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
