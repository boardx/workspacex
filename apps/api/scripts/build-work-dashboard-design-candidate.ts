import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DashboardDesignInput, DashboardDesignOutput } from "@repo/contracts/dashboard-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-dashboard-design-candidate"),
  packId: "work-dashboard-design",
  packVersion: "0.1.0",
  expectedStableIds: ["S163"],
  pendingReviewIds: ["S163"],
};

export const buildDashboardDesignCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(DashboardDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DashboardDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "dashboard-design", version: "0.1.0", capability_id: "WX-WORK-S163", metadata: { work } };
    const instructions = [
      "# S163 project dashboard design draft",
      "Call plan(input) in scripts/plan.cjs for a bounded synthetic project dashboard design.",
      "Keep exact metric refs, presentation requirements, and explicit blockers for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "dashboard-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
