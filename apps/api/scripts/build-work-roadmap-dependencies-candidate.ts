import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RoadmapDependenciesCandidateInput, RoadmapDependenciesCandidateOutput } from "@repo/contracts/roadmap-dependencies-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-roadmap-dependencies-candidate"),
  packId: "work-roadmap-dependencies",
  packVersion: "0.1.0",
  expectedStableIds: ["S069"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildRoadmapDependenciesCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S069",
      evalSuiteId: "S069",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S069-roadmap-planning.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RoadmapDependenciesCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RoadmapDependenciesCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "roadmap-planning", version: "1.0.1", capability_id: "WX-WORK-S069", metadata: { work } };
    const instructions = [
      "# S069 synthetic roadmap dependency preflight",
      "Validate the structured synthetic fixture and call preflight(input) in scripts/preflight.cjs.",
      "Reject dependency cycles and defer items without outcomes or prerequisites in later horizons. Keep cross-team and external acknowledgements visible.",
      "This is a synthetic dependency and horizon preview only. It does not reconcile actual capacity, commit work, or communicate externally.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "roadmap-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
