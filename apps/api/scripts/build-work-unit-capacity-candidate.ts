import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { UnitCapacityInput, UnitCapacityOutput } from "@repo/contracts/unit-capacity-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-unit-capacity-candidate"),
  packId: "work-unit-capacity",
  packVersion: "0.1.0",
  expectedStableIds: ["S137"],
  pendingReviewIds: ["S137"],
};

export const buildUnitCapacityCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S137",
      evalSuiteId: "S137",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S137-workforce-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(UnitCapacityInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(UnitCapacityOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "workforce-planning", version: "0.1.0", capability_id: "WX-WORK-S137", metadata: { work } };
    const instructions = [
      "# S137 offline unit capacity comparison",
      "Call compare(input) in scripts/compare.cjs to compare synthetic unit-period capacity and demand.",
      "Return headroom, shortfall or unknown against the stated inputs for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "workforce-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
