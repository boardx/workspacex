import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MatterManagementCandidateInput, MatterManagementCandidateOutput } from "@repo/contracts/matter-management-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-matter-management-candidate"),
  packId: "work-matter-management",
  packVersion: "0.1.0",
  expectedStableIds: ["S113"],
  pendingReviewIds: ["S113"],
};

export const buildMatterManagementCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S113",
      evalSuiteId: "S113",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S113-matter-management.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MatterManagementCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MatterManagementCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "matter-management", version: "0.1.0", capability_id: "WX-WORK-S113", metadata: { work } };
    const instructions = [
      "# S113 synthetic matter timeline review",
      "Call reviewTimeline(input) in scripts/review.cjs with a fixed synthetic event history and jurisdiction checklist.",
      "Check explicit sequence, chronological order and allowed transitions. Stop inferring state after the first unresolved event.",
      "Return a review-only draft. Do not create, reopen, close, route or schedule any matter.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "matter-management/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
