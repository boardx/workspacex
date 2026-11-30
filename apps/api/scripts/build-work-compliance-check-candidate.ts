import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ComplianceCheckCandidateInput, ComplianceCheckCandidateOutput } from "@repo/contracts/compliance-check-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-compliance-check-candidate"),
  packId: "work-compliance-check",
  packVersion: "0.1.0",
  expectedStableIds: ["S112"],
  pendingReviewIds: ["S112"],
};

export const buildComplianceCheckCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S112",
      evalSuiteId: "S112",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S112-compliance-check.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ComplianceCheckCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ComplianceCheckCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "compliance-check", version: "0.1.0", capability_id: "WX-WORK-S112", metadata: { work } };
    const instructions = [
      "# S112 synthetic checklist check",
      "Call check(input) in scripts/check.cjs with a fixed synthetic checklist and typed observations.",
      "Compare explicit Boolean evidence or a compatible numeric unit to the supplied rule. Keep gaps, conflict and incompatibility visible.",
      "Keep evaluation pending human review. Do not certify compliance or execute an action.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "compliance-check/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
