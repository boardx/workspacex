import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { EarningsAssumptionsInput, EarningsAssumptionsOutput } from "@repo/contracts/earnings-assumptions-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-earnings-assumptions-candidate"),
  packId: "work-earnings-assumptions",
  packVersion: "0.1.0",
  expectedStableIds: ["S096"],
  pendingReviewIds: ["S096"],
};

export const buildEarningsAssumptionsCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S096",
      evalSuiteId: "S096",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S096-earnings-preview.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(EarningsAssumptionsInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(EarningsAssumptionsOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "earnings-preview", version: "0.1.0", capability_id: "WX-WORK-S096", metadata: { work } };
    const instructions = [
      "# S096 offline earnings assumptions comparison",
      "Call compare(input) in scripts/compare.cjs to check supplied synthetic assumptions against prior-period figures.",
      "Retain evidence and calculate signed differences only on matching bases.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "earnings-preview/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
