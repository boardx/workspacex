import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundVarianceAnalysisInput, BoundVarianceAnalysisOutput } from "@repo/contracts/variance-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-variance-analysis-source-candidate"),
  packId: "work-variance-analysis",
  packVersion: "0.2.0",
  expectedStableIds: ["S085"],
  pendingReviewIds: ["S085"],
};

export const buildSourceBoundVarianceAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S085",
      evalSuiteId: "S085",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S085-variance-analysis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundVarianceAnalysisInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundVarianceAnalysisOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "variance-analysis", version: "0.2.0", capability_id: "WX-WORK-S085", metadata: { work } };
    const instructions = [
      "# S085 synthetic price and volume bridge",
      "The trial worker reads exact authorized actual and baseline artifacts for the same project, period and currency, then runs the packaged variance bridge.",
      "Use actual-volume price and baseline-price volume effects. Keep unknown operands explicit and do not recommend financial actions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "variance-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
