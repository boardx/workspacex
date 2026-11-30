import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundBoardFinanceReadinessInput, BoundBoardFinanceReadinessOutput } from "@repo/contracts/board-finance-readiness-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-board-finance-pack-source-candidate"),
  packId: "work-board-finance-pack",
  packVersion: "0.2.0",
  expectedStableIds: ["S091"],
  pendingReviewIds: ["S091"],
};

export const buildBoundBoardFinanceReadinessCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S091",
      evalSuiteId: "S091",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S091-board-finance-pack.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundBoardFinanceReadinessInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundBoardFinanceReadinessOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "board-finance-pack", version: "0.2.0", capability_id: "WX-WORK-S091", metadata: { work } };
    const instructions = [
      "# S091 synthetic board-finance readiness",
      "The worker resolves actor-owned current operating, variance, and liquidity trial artifacts before calling scripts/readiness.cjs.",
      "Keep exact Skill references, missing evidence and the human review requirement.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "board-finance-pack/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
