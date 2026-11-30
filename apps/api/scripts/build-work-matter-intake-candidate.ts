import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MatterIntakeCandidateInput, MatterIntakeCandidateOutput } from "@repo/contracts/matter-intake-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-matter-intake-candidate"),
  packId: "work-matter-intake",
  packVersion: "0.1.0",
  expectedStableIds: ["S114"],
  pendingReviewIds: ["S114"],
};

export const buildMatterIntakeCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S114",
      evalSuiteId: "S114",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S114-matter-intake.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MatterIntakeCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MatterIntakeCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "matter-intake", version: "0.1.0", capability_id: "WX-WORK-S114", metadata: { work } };
    const instructions = [
      "# S114 synthetic matter intake",
      "Call prepareIntake(input) in scripts/intake.cjs with the declared lane, explicit requested date, fixed observation date and synthetic source references.",
      "Use only the selected jurisdiction checklist for required evidence slots. Distinguish unknown lane, date and source gaps.",
      "Compare requested dates for triage only. Keep the output pending human review and do not create, route, schedule, publish, or send a matter.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "matter-intake/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
