import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { EngineeringEffectivenessCandidateInput, EngineeringEffectivenessCandidateOutput } from "@repo/contracts/engineering-effectiveness-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-engineering-effectiveness-candidate", import.meta.url)),
  packId: "work-engineering-effectiveness",
  packVersion: "0.1.0",
  expectedStableIds: ["S186"],
  pendingReviewIds: ["S186"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S186",
      evalSuiteId: "S186",
      domain: "Engineering & IT",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S186-engineering-effectiveness.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/skills",
        path: "skills/skill-creator/SKILL.md",
        commit: "e4bb5d960d87126ff3b3a8af1a104b7db67560ba",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "wshobson/agents",
        path: "plugins/business-analytics/skills/kpi-dashboard-design/SKILL.md",
        commit: "c96b5f6552dba32e4492307493ee613581430715",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(EngineeringEffectivenessCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(EngineeringEffectivenessCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "engineering-effectiveness", version: "0.1.0", capability_id: "WX-WORK-S186", metadata: { work } };
    const instructions = [
      "# S186 team delivery-flow comparison",
      "Validate a bounded synthetic team fixture and call measureEngineeringEffectiveness(input) in scripts/measure.cjs.",
      "Compare delivery count and median cycle time only for compatible windows with enough evidence.",
      "Preserve unknowns and source references. Do not evaluate individuals or infer causality.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "engineering-effectiveness/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
