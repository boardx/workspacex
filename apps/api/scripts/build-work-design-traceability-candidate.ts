import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DesignTraceabilityCandidateInput, DesignTraceabilityCandidateOutput } from "@repo/contracts/design-traceability-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-design-traceability-candidate"),
  packId: "work-design-traceability",
  packVersion: "0.1.0",
  expectedStableIds: ["S076"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDesignTraceabilityCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S076",
      evalSuiteId: "S076",
      domain: "Product / Design",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S076-design-handoff.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DesignTraceabilityCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DesignTraceabilityCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "design-handoff", version: "1.0.1", capability_id: "WX-WORK-S076", metadata: { work } };
    const instructions = [
      "# S076 synthetic draft traceability",
      "Validate the structured synthetic fixture and call trace(input) in scripts/trace.cjs.",
      "Project fixture criterion references to known requirement IDs, screen indices, and nodes. Decline unmapped criteria and overlapping vertical-slice nodes.",
      "Use structured synthetic snapshots only. This does not verify a real frozen prototype or PRD, decide readiness, approve gaps, or create tasks.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "design-handoff/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
