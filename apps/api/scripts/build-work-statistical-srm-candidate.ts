import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StatisticalSrmCandidateInput, StatisticalSrmCandidateOutput } from "@repo/contracts/statistical-srm-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-statistical-srm-candidate", import.meta.url)),
  packId: "work-statistical-srm",
  packVersion: "0.1.0",
  expectedStableIds: ["S161"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S161",
      evalSuiteId: "S161",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S161-statistical-analysis.md",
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
        path: "skills/statistical-analysis/SKILL.md",
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StatisticalSrmCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StatisticalSrmCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "statistical-analysis", version: "1.0.1", capability_id: "WX-WORK-S161", metadata: { work } };
    const instructions = [
      "# S161 synthetic experiment allocation preflight",
      "Call screenAllocation(input) in scripts/screen.cjs after validating the bounded synthetic allocation fixture.",
      "Report only allocation counts, the two-arm sample-ratio mismatch check and applicability. Keep outcome analysis disabled.",
      "This is not full S161. A cleared allocation check does not validate design, authorize S158 bypass, or establish an effect.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "statistical-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
