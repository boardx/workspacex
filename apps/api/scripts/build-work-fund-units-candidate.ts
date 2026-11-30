import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { FundUnitsInput, FundUnitsOutput } from "@repo/contracts/fund-units-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-fund-units-candidate"),
  packId: "work-fund-units",
  packVersion: "0.1.0",
  expectedStableIds: ["S100"],
  pendingReviewIds: ["S100"],
};

export const buildFundUnitsCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S100",
      evalSuiteId: "S100",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S100-fund-administration.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(FundUnitsInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(FundUnitsOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "fund-administration", version: "0.1.0", capability_id: "WX-WORK-S100", metadata: { work } };
    const instructions = [
      "# S100 offline fund unit reconciliation",
      "Call reconcile(input) in scripts/reconcile.cjs with synthetic unit balances and movement evidence.",
      "Return period unit reconciliation and evidence gaps for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "fund-administration/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
