import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoardMeetingPreparationInput, BoardMeetingPreparationOutput } from "@repo/contracts/board-meeting-preparation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-board-meeting-preparation-candidate"),
  packId: "work-board-meeting-preparation",
  packVersion: "0.1.0",
  expectedStableIds: ["S196"],
  pendingReviewIds: ["S196"],
};

export const buildBoardMeetingPreparationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S196",
      evalSuiteId: "S196",
      domain: "Executive",
      riskClass: "high",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S196-board-meeting-preparation.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoardMeetingPreparationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoardMeetingPreparationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "board-meeting-preparation", version: "1.0.1", capability_id: "WX-WORK-S196", metadata: { work } };
    const instructions = [
      "# S196 synthetic board pre-read readiness",
      "Call readiness(input) in scripts/readiness.cjs for a bounded synthetic meeting and pre-read worksheet.",
      "Calculate a draft deadline only from the supplied profile. Track late or missing material without asserting delivery or governance compliance.",
      "Keep the result confidential and provisional. This method does not create a resolution, approve, distribute, or schedule anything.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "board-meeting-preparation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
