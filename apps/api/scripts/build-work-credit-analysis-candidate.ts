import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CreditAnalysisCandidateInput, CreditAnalysisCandidateOutput } from "@repo/contracts/credit-analysis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-credit-analysis-candidate"),
  packId: "work-credit-analysis",
  packVersion: "0.1.0",
  expectedStableIds: ["S093"],
  pendingReviewIds: ["S093"],
};

export const buildCreditAnalysisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S093",
      evalSuiteId: "S093",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S093-credit-analysis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CreditAnalysisCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CreditAnalysisCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "credit-analysis", version: "0.1.0", capability_id: "WX-WORK-S093", metadata: { work } };
    const instructions = [
      "# S093 synthetic debt-service coverage worksheet",
      "Call coverage(input) in scripts/coverage.cjs with synthetic, same-period minor-unit cash-available, principal-due and interest-due evidence.",
      "Report missing or mismatched evidence and distinguish zero debt service from unknown amounts.",
      "Draft for human review. This worksheet does not make or recommend a lending decision.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "credit-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
