import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MeetingNotesInput, RevisedMeetingNotesOutput } from "@repo/contracts/meeting-notes-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-meeting-notes-revision-candidate"),
  packId: "work-meeting-notes",
  packVersion: "0.2.0",
  expectedStableIds: ["S006"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildMeetingNotesRevisionCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S006",
      evalSuiteId: "S006",
      domain: "Shared",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S006-meeting-summary.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MeetingNotesInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RevisedMeetingNotesOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "meeting-summary", version: "2.1.0", capability_id: "WX-WORK-S006", metadata: { work } };
    const instructions = [
      "# S006 annotated-notes draft",
      "Use scripts/extract.cjs only with the worker-bound notes text.",
      "Supported annotation lines are DECISION D1 | statement, PROPOSAL D2 | statement, CONDITIONAL D3 IF condition | statement and COMMIT D2 | I will deliver something.",
      "REPLACE D1 WITH D4 | statement records a notes-only replacement. It does not verify a reversal or confirm a decision.",
      "Keep notes-line provenance and require confirmation for all commitments. Do not send, assign or treat notes as verified meeting speech.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "meeting-summary/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
