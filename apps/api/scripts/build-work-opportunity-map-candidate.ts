import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OpportunityMapCandidateInput, OpportunityMapCandidateOutput } from "@repo/contracts/opportunity-map-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-opportunity-map-candidate"),
  packId: "work-opportunity-map",
  packVersion: "0.1.0",
  expectedStableIds: ["S065"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildOpportunityMapCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S065",
      evalSuiteId: "S065",
      domain: "Product & Design",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S065-opportunity-mapping.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OpportunityMapCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OpportunityMapCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "opportunity-mapping", version: "1.0.1", capability_id: "WX-WORK-S065", metadata: { work } };
    const instructions = [
      "# S065 synthetic assumption seed review",
      "Validate the structured synthetic fixture and call mapSeeds(input) in scripts/map.cjs.",
      "Keep explicitly typed solution seeds separate from needs, and link them only to a declared need.",
      "All needs remain assumptions. This slice neither classifies free text nor retrieves evidence, evaluates solutions, chooses targets, or produces a handoff.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "opportunity-mapping/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
