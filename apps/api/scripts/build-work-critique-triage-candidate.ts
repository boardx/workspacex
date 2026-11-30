import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CritiqueTriageInput, CritiqueTriageOutput } from "@repo/contracts/critique-triage-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-critique-triage-candidate"),
  packId: "work-critique-triage",
  packVersion: "2.0.0",
  expectedStableIds: ["S075"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildCritiqueTriageCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S075",
      evalSuiteId: "S075",
      domain: "Product & Design",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S075-design-critique.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CritiqueTriageInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CritiqueTriageOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "design-critique", version: "2.0.0", capability_id: "WX-WORK-S075", metadata: { work } };
    const instructions = [
      "# S075 offline design observation triage",
      "Call triage(input) in scripts/triage.cjs to route ordinary, synthetic observations by stage.",
      "Preserve deferred items and keep inferred issues distinct from observations.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "design-critique/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
