import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PolicyMonitoringCandidateInput, PolicyMonitoringCandidateOutput } from "@repo/contracts/policy-monitoring-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-policy-monitoring-candidate"),
  packId: "work-policy-monitoring",
  packVersion: "0.1.0",
  expectedStableIds: ["S110"],
  pendingReviewIds: ["S110"],
};

export const buildPolicyMonitoringCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S110",
      evalSuiteId: "S110",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S110-policy-monitoring.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PolicyMonitoringCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PolicyMonitoringCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "policy-monitoring", version: "0.1.0", capability_id: "WX-WORK-S110", metadata: { work } };
    const instructions = [
      "# S110 synthetic internal policy revision comparison",
      "Call compare(input) in scripts/compare.cjs with fixed synthetic internal policy revisions.",
      "Separate changed text from explicit control-link changes. Keep ambiguous section presence and unknown control links unresolved.",
      "Keep findings pending human review. Do not infer applicability, alter any policy or control, or schedule monitoring.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "policy-monitoring/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
