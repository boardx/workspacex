import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticDecisionScreenInput, SyntheticDecisionScreenOutput } from "@repo/contracts/decision-screen-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-decision-screen-candidate"),
  packId: "work-decision-screen",
  packVersion: "0.1.0",
  expectedStableIds: ["S012"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDecisionScreenCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S012",
      evalSuiteId: "S012",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S012-decision-brief.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticDecisionScreenInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticDecisionScreenOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "decision-brief", version: "2.0.0", capability_id: "WX-WORK-S012", metadata: { work } };
    const instructions = [
      "# S012 synthetic budget screening candidate",
      "Validate the synthetic input and call screen(input) in scripts/screen.cjs.",
      "Exclude options above the supplied cap. Missing estimates and currency mismatches require clarification.",
      "Claim references are synthetic fixture labels. Do not select an option, attest evidence, or mark risk assessed.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "decision-brief/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
