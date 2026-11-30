import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ComparableMultiplesInput, ComparableMultiplesOutput } from "@repo/contracts/comparable-multiples-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-comparable-multiples-candidate"),
  packId: "work-comparable-multiples",
  packVersion: "0.1.0",
  expectedStableIds: ["S089"],
  pendingReviewIds: ["S089"],
};

export const buildComparableMultiplesCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S089",
      evalSuiteId: "S089",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S089-comparable-companies.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ComparableMultiplesInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ComparableMultiplesOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "comparable-companies", version: "0.1.0", capability_id: "WX-WORK-S089", metadata: { work } };
    const instructions = [
      "# S089 offline synthetic comparable multiples",
      "Call compare(input) in scripts/compare.cjs to calculate a median for eligible synthetic observations.",
      "Require matching basis and report empty, missing or invalid measurements.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "comparable-companies/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
