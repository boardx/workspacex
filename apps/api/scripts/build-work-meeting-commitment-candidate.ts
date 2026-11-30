import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MeetingCommitmentInput, MeetingCommitmentOutput } from "@repo/contracts/meeting-commitment-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-meeting-commitment-candidate"),
  packId: "work-meeting-commitment",
  packVersion: "0.1.0",
  expectedStableIds: ["S005"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildMeetingCommitmentCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S005",
      evalSuiteId: "S005",
      domain: "Sales",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S005-meeting-prep.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MeetingCommitmentInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MeetingCommitmentOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "meeting-prep", version: "1.0.1", capability_id: "WX-WORK-S005", metadata: { work } };
    const instructions = [
      "# S005 synthetic ongoing-meeting commitment ledger",
      "Validate the structured synthetic fixture and call prepare(input) in scripts/prepare.cjs.",
      "Keep supplied citations, prioritize overdue internal commitments, and preserve unknown status and missing prior summaries.",
      "Source references are fixture data; this candidate does not retrieve meetings, verify access or send anything.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "meeting-prep/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
