import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundPerformanceAnalysisInput, BoundPerformanceAnalysisOutput } from "@repo/contracts/performance-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-performance-analysis-source-candidate"),
  packId: "work-performance-analysis",
  packVersion: "0.2.0",
  expectedStableIds: ["S181"],
  pendingReviewIds: ["S181"],
};

export const buildBoundPerformanceAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S181",
      evalSuiteId: "S181",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S181-performance-analysis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundPerformanceAnalysisInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundPerformanceAnalysisOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "performance-analysis", version: "0.2.0", capability_id: "WX-WORK-S181", metadata: { work } };
    const instructions = [
      "# S181 synthetic latency comparison",
      "The worker supplies exact authorized synthetic baseline, candidate and budget files to scripts/compare.cjs.",
      "Retain sample evidence, use nearest rank, and separate incomplete measurements from an observed budget breach.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "performance-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
