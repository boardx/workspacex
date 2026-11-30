import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticProcessMapInput, SyntheticProcessMapOutput } from "@repo/contracts/process-map-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-process-map-candidate"),
  packId: "work-process-map",
  packVersion: "0.1.0",
  expectedStableIds: ["S018"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildProcessMapCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S018",
      evalSuiteId: "S018",
      domain: "Operations",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S018-process-mapping.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticProcessMapInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticProcessMapOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "process-mapping", version: "2.0.0", capability_id: "WX-WORK-S018", metadata: { work } };
    const instructions = [
      "# S018 synthetic handoff wait preview",
      "Validate the synthetic input and call measure(input) in scripts/measure.cjs.",
      "Report the measured queue duration separately from activity, using nearest-rank p50 and p90.",
      "Never substitute an estimate for missing timestamps. This preview covers one cross-lane handoff.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "process-mapping/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
