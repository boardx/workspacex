import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticTaskGatesInput, SyntheticTaskGatesOutput } from "@repo/contracts/task-gates-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-task-gates-candidate"),
  packId: "work-task-gates",
  packVersion: "0.1.0",
  expectedStableIds: ["S017"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildTaskGatesCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(SyntheticTaskGatesInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticTaskGatesOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "task-extraction", version: "2.0.0", capability_id: "WX-WORK-S017", metadata: { work } };
    const instructions = [
      "# S017 synthetic meeting decision gates",
      "Call gate(input) in scripts/gate.cjs with the structured synthetic S006@2 fixture.",
      "Keep source evidence and due wording. Exclude rejected and superseded decisions; retain held commitments with their gate.",
      "This decision-gate slice does not assign owners, resolve dates, create tasks, or establish that a meeting record is confirmed.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "task-extraction/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
