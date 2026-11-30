import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ReferralLedgerInput, ReferralLedgerOutput } from "@repo/contracts/referral-ledger-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-referral-ledger-candidate"),
  packId: "work-referral-ledger",
  packVersion: "0.1.0",
  expectedStableIds: ["S060"],
  pendingReviewIds: ["S060"],
};

export const buildReferralLedgerCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S060",
      evalSuiteId: "S060",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S060-referral-program.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ReferralLedgerInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ReferralLedgerOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "referral-program", version: "0.1.0", capability_id: "WX-WORK-S060", metadata: { work } };
    const instructions = [
      "# S060 offline referral attribution ledger",
      "Call reconcile(input) in scripts/reconcile.cjs with bounded synthetic referral observations.",
      "Report repeated and conflicting events without granting rewards.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "referral-program/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
