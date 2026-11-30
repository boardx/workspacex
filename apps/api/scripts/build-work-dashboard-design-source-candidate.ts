import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundDashboardDesignInput, BoundDashboardDesignOutput } from "@repo/contracts/dashboard-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-dashboard-design-source-candidate"),
  packId: "work-dashboard-design",
  packVersion: "0.2.0",
  expectedStableIds: ["S163"],
  pendingReviewIds: ["S163"],
};

export const buildBoundDashboardDesignCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S163",
      evalSuiteId: "S163",
      domain: "Data",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S163-dashboard-design.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundDashboardDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundDashboardDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "dashboard-design", version: "0.2.0", capability_id: "WX-WORK-S163", metadata: { work } };
    const instructions = [
      "# S163 project dashboard design draft",
      "The trial worker resolves exact authorized S166 drafts and passes a synthetic project plan to scripts/plan.cjs.",
      "Keep exact metric refs, presentation requirements, and explicit blockers for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "dashboard-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
