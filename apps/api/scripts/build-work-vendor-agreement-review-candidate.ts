import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { VendorAgreementReviewCandidateInput, VendorAgreementReviewCandidateOutput } from "@repo/contracts/vendor-agreement-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-vendor-agreement-review-candidate"),
  packId: "work-vendor-agreement-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S105"],
  pendingReviewIds: ["S105"],
};

export const buildVendorAgreementReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S105",
      evalSuiteId: "S105",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S105-vendor-agreement-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(VendorAgreementReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(VendorAgreementReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "vendor-agreement-review", version: "0.1.0", capability_id: "WX-WORK-S105", metadata: { work } };
    const instructions = [
      "# S105 synthetic vendor service and renewal triage",
      "Call triage(input) in scripts/triage.cjs with synthetic fixed service commitments and review checklist.",
      "Only compare uptime in the declared measurement window. Keep missing or conflicting commitments distinct and preserve anchors.",
      "Flag the explicit automatic-renewal notice against the supplied threshold. If the jurisdiction overlay differs, suppress quotations and block. Always require human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "vendor-agreement-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
