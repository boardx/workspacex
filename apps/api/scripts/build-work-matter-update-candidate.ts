import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MatterUpdateCandidateInput, MatterUpdateCandidateOutput } from "@repo/contracts/matter-update-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-matter-update-candidate"),
  packId: "work-matter-update",
  packVersion: "0.1.0",
  expectedStableIds: ["S115"],
  pendingReviewIds: ["S115"],
};

export const buildMatterUpdateCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S115",
      evalSuiteId: "S115",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S115-matter-update.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MatterUpdateCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MatterUpdateCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "matter-update", version: "0.1.0", capability_id: "WX-WORK-S115", metadata: { work } };
    const instructions = [
      "# S115 synthetic matter update",
      "Call draftUpdate(input) in scripts/update.cjs with two fixed authorized synthetic matter snapshots.",
      "Preserve stage and blocker evidence, and distinguish explicit clearance from an absent or unknown blocker.",
      "Return a private review draft. Do not send an update, mutate the matter or change workflow state.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "matter-update/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
