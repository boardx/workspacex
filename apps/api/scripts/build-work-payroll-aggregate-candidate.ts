import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PayrollAggregateInput, PayrollAggregateOutput } from "@repo/contracts/payroll-aggregate-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-payroll-aggregate-candidate"),
  packId: "work-payroll-aggregate",
  packVersion: "0.1.0",
  expectedStableIds: ["S135"],
  pendingReviewIds: ["S135"],
};

export const buildPayrollAggregateCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S135",
      evalSuiteId: "S135",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S135-compensation-analysis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PayrollAggregateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PayrollAggregateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "compensation-analysis", version: "0.1.0", capability_id: "WX-WORK-S135", metadata: { work } };
    const instructions = [
      "# S135 offline aggregate documentation reconciliation",
      "Call reconcile(input) in scripts/reconcile.cjs to check synthetic aggregate report arithmetic.",
      "Return missing values and basis mismatches without adjudicating compensation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "compensation-analysis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
