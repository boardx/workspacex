import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { NdaReviewCandidateInput, NdaReviewCandidateOutput } from "@repo/contracts/nda-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-nda-review-candidate"),
  packId: "work-nda-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S104"],
  pendingReviewIds: ["S104"],
};

export const buildNdaReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S104",
      evalSuiteId: "S104",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S104-nda-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(NdaReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(NdaReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "nda-review", version: "0.1.0", capability_id: "WX-WORK-S104", metadata: { work } };
    const instructions = [
      "# S104 synthetic NDA obligation triage",
      "Call triage(input) in scripts/triage.cjs with synthetic confidentiality obligations and the explicitly selected review checklist.",
      "Preserve direction and source anchors. Treat unstated terms, missing directions and conflicting duration evidence as unresolved. Compare only explicit days to the supplied checklist threshold.",
      "Suppress quotations if the jurisdiction overlay mismatches. Always wait for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "nda-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
