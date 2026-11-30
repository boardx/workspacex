import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundTreasuryReserveInput, BoundTreasuryReserveOutput } from "@repo/contracts/treasury-reserve-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-treasury-planning-source-candidate"),
  packId: "work-treasury-planning",
  packVersion: "0.2.0",
  expectedStableIds: ["S092"],
  pendingReviewIds: ["S092"],
};

export const buildBoundTreasuryReserveCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S092",
      evalSuiteId: "S092",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S092-treasury-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundTreasuryReserveInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundTreasuryReserveOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "treasury-planning", version: "0.2.0", capability_id: "WX-WORK-S092", metadata: { work } };
    const instructions = [
      "# S092 synthetic reserve coverage",
      "The trial worker passes the exact authorized current treasury reserve artifact to scripts/reserve.cjs.",
      "Distinguish cash-only coverage from hypothetical available-facility coverage. Preserve source labels and unknown resources.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "treasury-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
