import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ContractReviewCandidateInput, ContractReviewCandidateOutput } from "@repo/contracts/contract-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-contract-review-candidate"),
  packId: "work-contract-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S103"],
  pendingReviewIds: ["S103"],
};

export const buildContractReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S103",
      evalSuiteId: "S103",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S103-contract-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ContractReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ContractReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "contract-review", version: "0.1.0", capability_id: "WX-WORK-S103", metadata: { work } };
    const instructions = [
      "# S103 synthetic contract playbook comparison",
      "Call compare(input) in scripts/compare.cjs with synthetic source clauses and an explicitly selected jurisdiction playbook.",
      "Preserve exact clause anchors and mark missing, deviating or conflicting text without making legal conclusions.",
      "When the jurisdiction overlay does not match, block the comparison and wait for a matching playbook. Keep every result pending human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "contract-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
