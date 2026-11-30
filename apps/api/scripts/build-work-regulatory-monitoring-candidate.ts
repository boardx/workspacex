import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RegulatoryMonitoringCandidateInput, RegulatoryMonitoringCandidateOutput } from "@repo/contracts/regulatory-monitoring-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-regulatory-monitoring-candidate"),
  packId: "work-regulatory-monitoring",
  packVersion: "0.1.0",
  expectedStableIds: ["S108"],
  pendingReviewIds: ["S108"],
};

export const buildRegulatoryMonitoringCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S108",
      evalSuiteId: "S108",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S108-regulatory-monitoring.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RegulatoryMonitoringCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RegulatoryMonitoringCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "regulatory-monitoring", version: "0.1.0", capability_id: "WX-WORK-S108", metadata: { work } };
    const instructions = [
      "# S108 synthetic regulatory notice snapshot comparison",
      "Call compare(input) in scripts/compare.cjs with two fixed synthetic snapshots from the explicitly selected jurisdiction.",
      "Track exact notice identifiers, anchors and changed fields. Treat absent rows in incomplete snapshots as unknown.",
      "An absence is only an observation about the supplied snapshot. Preserve human review and do not schedule, monitor live services, or claim legal status.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "regulatory-monitoring/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
