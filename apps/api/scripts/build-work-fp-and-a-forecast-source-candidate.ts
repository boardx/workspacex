import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundOperatingForecastInput, BoundOperatingForecastOutput } from "@repo/contracts/operating-forecast-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-fp-and-a-forecast-source-candidate"),
  packId: "work-fp-and-a-forecast",
  packVersion: "0.2.0",
  expectedStableIds: ["S079"],
  pendingReviewIds: ["S079"],
};

export const buildBoundOperatingForecastCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S079",
      evalSuiteId: "S079",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S079-fp-and-a-forecast.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundOperatingForecastInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundOperatingForecastOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "fp-and-a-forecast", version: "0.2.0", capability_id: "WX-WORK-S079", metadata: { work } };
    const instructions = [
      "# S079 driver-based operating forecast",
      "The trial worker passes the exact authorized operating drivers file to scripts/forecast.cjs.",
      "Preserve evidence per driver and leave revenue, variable cost or operating result unknown whenever a required input is missing.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "fp-and-a-forecast/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
