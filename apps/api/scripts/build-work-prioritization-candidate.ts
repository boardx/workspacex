import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticPrioritizationInput, SyntheticPrioritizationOutput } from "@repo/contracts/prioritization-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-prioritization-candidate"),
  packId: "work-prioritization",
  packVersion: "0.1.0",
  expectedStableIds: ["S068"],
  passSections: ["## 第一阶段"],
};

export const buildPrioritizationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S068",
      evalSuiteId: "S068",
      domain: "Product",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S068-prioritization.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticPrioritizationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticPrioritizationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "prioritization", version: "1.0.1", capability_id: "WX-WORK-S068", metadata: { work } };
    const instructions = [
      "# S068 synthetic ICE scoring candidate",
      "Validate the synthetic input and call scoreIce(input) in scripts/rank.cjs.",
      "Return input-order audit scores only. Use the supplied factors, cap assumed confidence, and omit candidates with missing ease from scoring.",
      "The supplied factors are synthetic estimates. This preview does not assign bands, select work, or write to projects.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "prioritization/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
