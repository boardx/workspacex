import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DiscoveryCriteriaCandidateInput, DiscoveryCriteriaCandidateOutput } from "@repo/contracts/discovery-criteria-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-discovery-criteria-candidate"),
  packId: "work-discovery-criteria",
  packVersion: "0.1.0",
  expectedStableIds: ["S061"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDiscoveryCriteriaCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S061",
      evalSuiteId: "S061",
      domain: "Product & Design",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S061-product-discovery.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DiscoveryCriteriaCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DiscoveryCriteriaCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "product-discovery", version: "1.0.1", capability_id: "WX-WORK-S061", metadata: { work } };
    const instructions = [
      "# S061 synthetic discovery criterion validation",
      "Validate the structured synthetic fixture and call freeze(input) in scripts/freeze.cjs.",
      "Validate explicit interview pass/fail thresholds and freeze their canonical criteria without presentation labels.",
      "This slice uses synthetic authored criteria and neither runs research, contacts participants, reads customer data nor interprets results.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "product-discovery/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
