import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundCashFlowForecastInput, BoundCashFlowForecastOutput } from "@repo/contracts/cash-flow-forecast-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-cash-flow-forecast-source-candidate"),
  packId: "work-cash-flow-forecast",
  packVersion: "0.2.0",
  expectedStableIds: ["S081"],
  pendingReviewIds: ["S081"],
};

export const buildBoundCashFlowForecastCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S081",
      evalSuiteId: "S081",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S081-cash-flow-forecast.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundCashFlowForecastInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundCashFlowForecastOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "cash-flow-forecast", version: "0.2.0", capability_id: "WX-WORK-S081", metadata: { work } };
    const instructions = [
      "# S081 dated cash flow forecast",
      "The worker passes exact authorized opening, base and downside project artifacts to scripts/forecast.cjs.",
      "Retain movement evidence and unknown balances. Return an analysis draft for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "cash-flow-forecast/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
