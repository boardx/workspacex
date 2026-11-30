import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { TaskGatesSourceInput, TaskGatesSourceOutput } from "@repo/contracts/task-gates-source-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-task-gates-source-candidate"),
  packId: "work-task-gates",
  packVersion: "0.2.0",
  expectedStableIds: ["S017"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildTaskGatesSourceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S017",
      evalSuiteId: "S017",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S017-task-extraction.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(TaskGatesSourceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(TaskGatesSourceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "task-extraction", version: "3.0.0", capability_id: "WX-WORK-S017", metadata: { work } };
    const instructions = [
      "# S017 notes commitment handoff",
      "Call prepare(input) in scripts/gate.cjs using the worker-bound S006 notes draft and receipt.",
      "Exclude superseded commitments and retain the original notes lines. All surviving commitments require human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "task-extraction/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
