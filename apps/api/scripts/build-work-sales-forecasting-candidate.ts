import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SalesForecastingCandidateInput, SalesForecastingCandidateOutput } from "@repo/contracts/sales-forecasting-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sales-forecasting-candidate"),
  packId: "work-sales-forecasting",
  packVersion: "1.1.0",
  expectedStableIds: ["S031"],
};

export const buildSalesForecastingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S031",
      evalSuiteId: "S031",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S031-forecasting.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SalesForecastingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SalesForecastingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "forecasting", version: "1.1.0", capability_id: "WX-WORK-S031", metadata: { work } };
    const instructions = [
      "# S031 synthetic weighted sales pipeline",
      "Call estimate(input) in scripts/estimate.cjs with a synthetic sales snapshot and supplied stage probability policy.",
      "Round each eligible line to minor currency units and withhold the pipeline total for unknowns or mixed currency.",
      "Return a pending forecast estimate. No external action or definitive commercial decision.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "forecasting/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
