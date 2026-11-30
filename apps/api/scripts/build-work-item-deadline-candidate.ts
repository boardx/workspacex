import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { WorkItemDeadlineCandidateInput, WorkItemDeadlineCandidateOutput } from "@repo/contracts/work-item-proposals-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-item-deadline-candidate"),
  packId: "work-item-proposals",
  packVersion: "0.2.0",
  expectedStableIds: ["S142"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildWorkItemDeadlineCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S142",
      evalSuiteId: "S142",
      domain: "Operations & Project",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S142-work-item-management.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(WorkItemDeadlineCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(WorkItemDeadlineCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "work-item-management", version: "1.1.0", capability_id: "WX-WORK-S142", metadata: { work } };
    const instructions = [
      "# S142 synthetic work item proposal and duplicate review",
      "Validate the structured synthetic fixture and call propose(input) in scripts/propose.cjs.",
      "Retain the raw deadline. Resolve only explicit zh-CN Shanghai day expressions or fixture-backed Chinese working days; leave unsupported dates unresolvable. Preserve no-op duplicates and review-only proposals.",
      "Fixture owners are declared for test use. This package does not read the board, resolve real membership, apply changes or approve anything.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "work-item-management/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
