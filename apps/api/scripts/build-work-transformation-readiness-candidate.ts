import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { TransformationReadinessInput, TransformationReadinessOutput } from "@repo/contracts/transformation-readiness-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-transformation-readiness-candidate"),
  packId: "work-transformation-readiness",
  packVersion: "0.1.0",
  expectedStableIds: ["S200"],
  pendingReviewIds: ["S200"],
};

export const buildTransformationReadinessCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S200",
      evalSuiteId: "S200",
      domain: "Executive & Strategy",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S200-ai-transformation-assessment.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(TransformationReadinessInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(TransformationReadinessOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ai-transformation-assessment", version: "0.1.0", capability_id: "WX-WORK-S200", metadata: { work } };
    const instructions = [
      "# S200 offline transformation evidence review",
      "Call assess(input) in scripts/assess.cjs to check bounded synthetic workstream observations.",
      "Retain evidence references and distinguish absent, conflicting and unfavorable evidence for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ai-transformation-assessment/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
