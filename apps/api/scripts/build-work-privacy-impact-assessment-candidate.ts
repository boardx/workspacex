import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PrivacyImpactAssessmentCandidateInput, PrivacyImpactAssessmentCandidateOutput } from "@repo/contracts/privacy-impact-assessment-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-privacy-impact-assessment-candidate"),
  packId: "work-privacy-impact-assessment",
  packVersion: "0.1.0",
  expectedStableIds: ["S124"],
  pendingReviewIds: ["S124"],
};

export const buildPrivacyImpactAssessmentCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S124",
      evalSuiteId: "S124",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S124-privacy-impact-assessment.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PrivacyImpactAssessmentCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PrivacyImpactAssessmentCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "privacy-impact-assessment", version: "0.1.0", capability_id: "WX-WORK-S124", metadata: { work } };
    const instructions = [
      "# S124 synthetic privacy-purpose evidence comparison",
      "Call compare(input) in scripts/compare.cjs with symbolic field metadata and a fixed purpose checklist.",
      "Keep unknown purpose and uncertain necessity distinct from a field outside the declared scope.",
      "Return a review-only matrix. Do not perform processing, grant access, or certify compliance.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "privacy-impact-assessment/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
