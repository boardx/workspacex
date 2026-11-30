import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { TrendAlignmentCandidateInput, TrendAlignmentCandidateOutput } from "@repo/contracts/trend-alignment-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-trend-alignment-candidate", import.meta.url)),
  packId: "work-trend-alignment",
  packVersion: "0.1.0",
  expectedStableIds: ["S168"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S168",
      evalSuiteId: "S168",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S168-trend-analysis.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "data/skills/statistical-analysis/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "K-Dense-AI/claude-scientific-skills",
        path: "skills/statsmodels/references/time_series.md",
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(TrendAlignmentCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(TrendAlignmentCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "trend-analysis", version: "1.0.1", capability_id: "WX-WORK-S168", metadata: { work } };
    const instructions = [
      "# S168 monthly series alignment",
      "Validate a bounded synthetic monthly fixture and call alignTrend(input) in scripts/align.cjs.",
      "Use comparable months only and never bridge a declared definition break.",
      "Return descriptive comparisons and explicit omissions. Do not infer persistence, estimate change points or forecast.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "trend-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
