import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MarketSizingCandidateInput, MarketSizingCandidateOutput } from "@repo/contracts/market-sizing-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-market-sizing-candidate", import.meta.url)),
  packId: "work-market-sizing",
  packVersion: "0.1.0",
  expectedStableIds: ["S167"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S167",
      evalSuiteId: "S167",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S167-market-sizing.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "RefoundAI/lenny-skills",
        path: "skills/evaluating-startup-ideas/references/artifacts.md",
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "K-Dense-AI/claude-scientific-skills",
        path: "skills/market-research-reports/scripts/calculate_market_sizing.py",
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MarketSizingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MarketSizingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "market-sizing", version: "1.0.1", capability_id: "WX-WORK-S167", metadata: { work } };
    const instructions = [
      "# S167 synthetic product or service sizing",
      "Validate a bounded synthetic fixture and call calculateMarketSize(input) in scripts/calculate.cjs.",
      "Keep two independent TAM estimates, report reconciliation and hold unsupported shares.",
      "This directional draft does not establish source authority, recommend investment or predict revenue.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "market-sizing/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
