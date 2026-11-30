import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { LaunchTierCandidateInput, LaunchTierCandidateOutput } from "@repo/contracts/launch-tier-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-launch-tier-candidate"),
  packId: "work-launch-tier",
  packVersion: "0.1.0",
  expectedStableIds: ["S073"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildLaunchTierCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S073",
      evalSuiteId: "S073",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S073-product-launch.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(LaunchTierCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(LaunchTierCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "product-launch", version: "1.0.1", capability_id: "WX-WORK-S073", metadata: { work } };
    const instructions = [
      "# S073 synthetic product launch tier review",
      "Validate the structured synthetic fixture and call classify(input) in scripts/tier.cjs.",
      "Use four explicitly bounded synthetic dimensions to calculate the tier. Exclude internal-only changes and show high-tier evidence gaps.",
      "The result is a classification preview. It does not certify gates or readiness, publish, or trigger any rollout or communication.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "product-launch/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
