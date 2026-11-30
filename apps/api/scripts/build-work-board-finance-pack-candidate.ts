import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoardFinanceReadinessInput, BoardFinanceReadinessOutput } from "@repo/contracts/board-finance-readiness-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-board-finance-pack-candidate"),
  packId: "work-board-finance-pack",
  packVersion: "0.1.0",
  expectedStableIds: ["S091"],
  pendingReviewIds: ["S091"],
};

export const buildBoardFinanceReadinessCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(BoardFinanceReadinessInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoardFinanceReadinessOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "board-finance-pack", version: "0.1.0", capability_id: "WX-WORK-S091", metadata: { work } };
    const instructions = [
      "# S091 synthetic board-finance readiness",
      "Call readiness(input) in scripts/readiness.cjs with bounded synthetic operating, variance and liquidity evidence for a common month and currency.",
      "Keep exact Skill references, missing evidence and the human review requirement.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "board-finance-pack/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
