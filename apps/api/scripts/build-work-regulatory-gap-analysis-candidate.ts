import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RegulatoryGapAnalysisCandidateInput, RegulatoryGapAnalysisCandidateOutput } from "@repo/contracts/regulatory-gap-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-regulatory-gap-analysis-candidate"),
  packId: "work-regulatory-gap-analysis",
  packVersion: "0.1.0",
  expectedStableIds: ["S109"],
  pendingReviewIds: ["S109"],
};

export const buildRegulatoryGapAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S109",
      evalSuiteId: "S109",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S109-regulatory-gap-analysis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RegulatoryGapAnalysisCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RegulatoryGapAnalysisCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "regulatory-gap-analysis", version: "0.1.0", capability_id: "WX-WORK-S109", metadata: { work } };
    const instructions = [
      "# S109 synthetic control gap evidence matrix",
      "Call compare(input) in scripts/compare.cjs with a synthetic jurisdiction checklist and explicit dated control observations.",
      "Compare the latest eligible observations against the supplied requirement map. Preserve missing, conflicting and upcoming rows and exact evidence references.",
      "Keep output pending human review. Do not infer applicability, certify compliance, or create actions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "regulatory-gap-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
