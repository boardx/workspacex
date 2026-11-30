import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ClosePathCandidateInput, ClosePathCandidateOutput } from "@repo/contracts/close-path-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-close-path-candidate"),
  packId: "work-close-path",
  packVersion: "0.1.0",
  expectedStableIds: ["S032"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildClosePathCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S032",
      evalSuiteId: "S032",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S032-close-plan.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ClosePathCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ClosePathCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "close-plan", version: "1.0.1", capability_id: "WX-WORK-S032", metadata: { work } };
    const instructions = [
      "# S032 synthetic close-path schedule",
      "Validate the structured synthetic fixture and call schedule(input) in scripts/schedule.cjs.",
      "Forward schedule synthetic mutual steps on the supplied working dates, rejecting cycles and exposing missing duration or missing completion evidence.",
      "This preview cannot approve an opportunity, select an actual close date, write CRM data, or contact anyone.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "close-plan/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
