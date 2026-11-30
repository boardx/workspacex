import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ReviewAgendaInput, ReviewAgendaOutput } from "@repo/contracts/review-agenda-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-review-agenda-candidate"),
  packId: "work-review-agenda",
  packVersion: "0.1.0",
  expectedStableIds: ["S134"],
  pendingReviewIds: ["S134"],
};

export const buildReviewAgendaCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S134",
      evalSuiteId: "S134",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S134-performance-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ReviewAgendaInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ReviewAgendaOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "performance-review", version: "0.1.0", capability_id: "WX-WORK-S134", metadata: { work } };
    const instructions = [
      "# S134 offline review agenda",
      "Call review(input) in scripts/review.cjs to review a generic synthetic agenda.",
      "Identify absent, uncited or out-of-order phases in a blank template.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "performance-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
