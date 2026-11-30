import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StatementReconciliationInput, StatementReconciliationOutput } from "@repo/contracts/statement-reconciliation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-statement-reconciliation-candidate"),
  packId: "work-statement-reconciliation",
  packVersion: "0.1.0",
  expectedStableIds: ["S087"],
  pendingReviewIds: ["S087"],
};

export const buildStatementReconciliationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S087",
      evalSuiteId: "S087",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S087-three-statement-model.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StatementReconciliationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StatementReconciliationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "three-statement-model", version: "0.1.0", capability_id: "WX-WORK-S087", metadata: { work } };
    const instructions = [
      "# S087 offline three-statement reconciliation",
      "Call reconcile(input) in scripts/reconcile.cjs to cross-check synthetic historical statement values in integer minor units.",
      "Keep reconciliation discrepancies and unknowns explicit. The draft contains no forecasts, approvals or credit conclusions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "three-statement-model/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
