import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { InterviewAgendaInput, InterviewAgendaOutput } from "@repo/contracts/interview-agenda-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-interview-agenda-candidate"),
  packId: "work-interview-agenda",
  packVersion: "2.0.0",
  expectedStableIds: ["S062"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildInterviewAgendaCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S062",
      evalSuiteId: "S062",
      domain: "Product & Design",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S062-user-interview-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(InterviewAgendaInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(InterviewAgendaOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "user-interview-planning", version: "2.0.0", capability_id: "WX-WORK-S062", metadata: { work } };
    const instructions = [
      "# S062 offline interview agenda",
      "Call plan(input) in scripts/plan.cjs to check synthetic interview meeting plans.",
      "Retain coverage, time and consent-briefing gaps for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "user-interview-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
