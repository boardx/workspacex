import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AiImpactAssessmentCandidateInput, AiImpactAssessmentCandidateOutput } from "@repo/contracts/ai-impact-assessment-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-ai-impact-assessment-candidate"),
  packId: "work-ai-impact-assessment",
  packVersion: "0.1.0",
  expectedStableIds: ["S125"],
  pendingReviewIds: ["S125"],
};

export const buildAiImpactAssessmentCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S125",
      evalSuiteId: "S125",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S125-ai-impact-assessment.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AiImpactAssessmentCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AiImpactAssessmentCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ai-impact-assessment", version: "0.1.0", capability_id: "WX-WORK-S125", metadata: { work } };
    const instructions = [
      "# S125 synthetic AI impact evidence review",
      "Call assess(input) in scripts/assess.cjs with a synthetic system inventory and a supplied jurisdiction checklist.",
      "Keep unknown applicability, missing evidence and conflicting evidence distinct.",
      "Return a review-only matrix. Do not issue authorization or certify regulatory compliance.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ai-impact-assessment/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
