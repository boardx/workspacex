import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PeopleAnalyticsCandidateInput, PeopleAnalyticsCandidateOutput } from "@repo/contracts/people-analytics-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-people-analytics-candidate"),
  packId: "work-people-analytics",
  packVersion: "0.1.0",
  expectedStableIds: ["S136"],
  pendingReviewIds: ["S136"],
};

export const buildPeopleAnalyticsCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S136",
      evalSuiteId: "S136",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S136-people-analytics.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PeopleAnalyticsCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PeopleAnalyticsCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "people-analytics", version: "0.1.0", capability_id: "WX-WORK-S136", metadata: { work } };
    const instructions = [
      "# S136 synthetic aggregate participation coverage",
      "Call calculate(input) in scripts/calculate.cjs with only synthetic aggregate counts and matching metric definitions.",
      "Suppress cohorts below the specified minimum; distinguish missing values from observed zero.",
      "Return aggregate review notes. Do not evaluate, rank, or recommend personnel.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "people-analytics/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
