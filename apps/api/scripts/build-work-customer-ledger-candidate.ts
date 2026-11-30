import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CustomerLedgerInput, CustomerLedgerOutput } from "@repo/contracts/customer-ledger-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-customer-ledger-candidate"),
  packId: "work-customer-ledger",
  packVersion: "2.0.0",
  expectedStableIds: ["S009"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildCustomerLedgerCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S009",
      evalSuiteId: "S009",
      domain: "Shared / Universal",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S009-customer-research.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CustomerLedgerInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CustomerLedgerOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "customer-research", version: "2.0.0", capability_id: "WX-WORK-S009", metadata: { work } };
    const instructions = [
      "# S009 offline customer evidence ledger",
      "Call collect(input) in scripts/collect.cjs with synthetic source and consent annotations.",
      "Group qualifying direct references by account and report excluded totals without details.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "customer-research/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
