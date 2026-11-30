import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { TierGridInput, TierGridOutput } from "@repo/contracts/tier-grid-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-tier-grid-candidate"),
  packId: "work-tier-grid",
  packVersion: "2.0.0",
  expectedStableIds: ["S022"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildTierGridCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S022",
      evalSuiteId: "S022",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S022-account-tiering.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(TierGridInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(TierGridOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "account-tiering", version: "2.0.0", capability_id: "WX-WORK-S022", metadata: { work } };
    const instructions = [
      "# S022 offline company tier grid",
      "Call classify(input) in scripts/classify.cjs to apply the bounded two-axis synthetic tier grid.",
      "Report the normalized score, usable weight, and tier for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "account-tiering/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
