import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SprintCapacityCandidateInput, SprintCapacityCandidateOutput } from "@repo/contracts/sprint-capacity-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sprint-capacity-candidate"),
  packId: "work-sprint-capacity",
  packVersion: "0.1.0",
  expectedStableIds: ["S070"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildSprintCapacityCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S070",
      evalSuiteId: "S070",
      domain: "Product & Delivery",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S070-sprint-planning.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SprintCapacityCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SprintCapacityCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sprint-planning", version: "1.0.1", capability_id: "WX-WORK-S070", metadata: { work } };
    const instructions = [
      "# S070 synthetic cold-start capacity preflight",
      "Validate the structured synthetic fixture and call preflight(input) in scripts/capacity.cjs.",
      "Compute weekday capacity and required team estimates for caller-declared fixtures. Apply the cold-start limit regardless of the requested ceiling.",
      "US weekday fallback only. This preflight does not resolve a CN calendar, attest a roster, approve a plan, select sprint scope, or write work items.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sprint-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
