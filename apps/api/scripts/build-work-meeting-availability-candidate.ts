import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MeetingAvailabilityCandidateInput, MeetingAvailabilityCandidateOutput } from "@repo/contracts/meeting-availability-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-meeting-availability-candidate"),
  packId: "work-meeting-availability",
  packVersion: "0.1.0",
  expectedStableIds: ["S027"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildMeetingAvailabilityCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S027",
      evalSuiteId: "S027",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S027-meeting-scheduling.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MeetingAvailabilityCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MeetingAvailabilityCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "meeting-scheduling", version: "0.1.0", capability_id: "WX-WORK-S027", metadata: { work } };
    const instructions = [
      "# S027 synthetic stated meeting availability",
      "Validate the structured synthetic fixture and call availability(input) in scripts/availability.cjs.",
      "Intersect declared working-free windows after busy exclusions and the two-hour lead time. Prefer multiple organizer-local dates.",
      "Working-free windows are synthetic and already incorporate local working-day and holiday constraints. This candidate cannot read calendars, resolve contact information, send an invite, or book.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "meeting-scheduling/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
