import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OrgCoverageInput, OrgCoverageOutput } from "@repo/contracts/org-coverage-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-org-coverage-candidate"),
  packId: "work-org-coverage",
  packVersion: "0.1.0",
  expectedStableIds: ["S139"],
  pendingReviewIds: ["S139"],
};

export const buildOrgCoverageCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S139",
      evalSuiteId: "S139",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S139-org-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OrgCoverageInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OrgCoverageOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "org-planning", version: "0.1.0", capability_id: "WX-WORK-S139", metadata: { work } };
    const instructions = [
      "# S139 offline unit responsibility coverage",
      "Call review(input) in scripts/review.cjs to reconcile declared process-to-unit responsibilities.",
      "Report missing or ambiguous responsibility evidence without assigning units or people.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "org-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
