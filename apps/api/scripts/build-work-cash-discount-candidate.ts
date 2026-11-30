import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CashDiscountInput, CashDiscountOutput } from "@repo/contracts/cash-discount-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-cash-discount-candidate"),
  packId: "work-cash-discount",
  packVersion: "0.1.0",
  expectedStableIds: ["S088"],
  pendingReviewIds: ["S088"],
};

export const buildCashDiscountCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S088",
      evalSuiteId: "S088",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S088-dcf-valuation.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CashDiscountInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CashDiscountOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "dcf-valuation", version: "0.1.0", capability_id: "WX-WORK-S088", metadata: { work } };
    const instructions = [
      "# S088 offline synthetic discounted cash flow",
      "Call calculate(input) in scripts/calculate.cjs with explicit synthetic cash flow and discount factors.",
      "Return rounded period values and suppress the total when any period is unknown.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "dcf-valuation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
