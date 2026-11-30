import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticProcessRcaInput, SyntheticProcessRcaOutput } from "@repo/contracts/process-rca-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-process-rca-candidate"),
  packId: "work-process-rca",
  packVersion: "0.1.0",
  expectedStableIds: ["S011"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildProcessRcaCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S011",
      evalSuiteId: "S011",
      domain: "Operations",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S011-root-cause-analysis.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticProcessRcaInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticProcessRcaOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "root-cause-analysis", version: "1.0.1", capability_id: "WX-WORK-S011", metadata: { work } };
    const instructions = [
      "# S011 synthetic process-deviation counterfactual preview",
      "Validate synthetic input and call analyze(input) in scripts/analyze.cjs.",
      "Use distinct baseline and intervention evidence IDs. Compare occurrence and escape checks independently.",
      "Return provisional or inconclusive. Evidence IDs in this preview are synthetic observations, pending independent source and condition verification.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "root-cause-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
