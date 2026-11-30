import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { InvestmentThesisCandidateInput, InvestmentThesisCandidateOutput } from "@repo/contracts/investment-thesis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-investment-thesis-candidate"),
  packId: "work-investment-thesis",
  packVersion: "0.1.0",
  expectedStableIds: ["S094"],
  pendingReviewIds: ["S094"],
};

export const buildInvestmentThesisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S094",
      evalSuiteId: "S094",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S094-investment-thesis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(InvestmentThesisCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(InvestmentThesisCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "investment-thesis", version: "0.1.0", capability_id: "WX-WORK-S094", metadata: { work } };
    const instructions = [
      "# S094 synthetic thesis evidence worksheet",
      "Call review(input) in scripts/review.cjs with bounded synthetic hypotheses and dated, preclassified evidence.",
      "Keep supporting, contrary, inconclusive and stale evidence visible. Evidence classifications remain supplied worksheet labels for human review.",
      "Do not issue investment recommendations, rankings, forecasts, or trade decisions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "investment-thesis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
