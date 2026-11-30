import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DeployChecklistInput, DeployChecklistOutput } from "@repo/contracts/deploy-checklist-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-deploy-checklist-candidate"),
  packId: "work-deploy-checklist",
  packVersion: "0.1.0",
  expectedStableIds: ["S178"],
  pendingReviewIds: ["S178"],
};

export const buildDeployChecklistCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S178",
      evalSuiteId: "S178",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S178-deploy-checklist.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DeployChecklistInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DeployChecklistOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "deploy-checklist", version: "0.1.0", capability_id: "WX-WORK-S178", metadata: { work } };
    const instructions = [
      "# S178 offline release evidence checklist",
      "Call checklist(input) in scripts/checklist.cjs with structured synthetic release evidence summaries.",
      "Keep exact release references and distinguish documented, open, unknown, missing or stale evidence for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "deploy-checklist/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
