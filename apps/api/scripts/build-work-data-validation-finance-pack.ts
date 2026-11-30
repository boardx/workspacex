import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { FinanceLedgerInput, FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-validation-finance"),
  packId: "work-data-validation",
  packVersion: "0.3.0",
  expectedStableIds: ["S158"],
  passSections: ["## 第一阶段"],
};

export const buildDataValidationFinance = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S158",
      evalSuiteId: "S158",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S158-data-validation.md",
        commit: "cc982b5d4edec83a0e8209a6eda9fd1a874eff5c",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(FinanceLedgerInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(FinanceLedgerOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-validation", version: "3.0.0", capability_id: "WX-WORK-S158", metadata: { work } };
    const instructions = [
      "# S158 synthetic finance-ledger reconciliation candidate",
      "Call reconcile(input) in scripts/reconcile.cjs with server-bound PBC and ledger snapshots.",
      "Compare declared composite keys in the same period and currency. Use base-10 integer minor units with zero tolerance.",
      "Keep duplicate keys and missing amounts unverifiable. List exact exceptions, snapshot counts and an arithmetic bridge when possible.",
      "Hold the downstream gate while required finance rule families are unverified. Do not write to either source.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-validation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
