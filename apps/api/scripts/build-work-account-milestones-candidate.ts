import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AccountMilestonesInput, AccountMilestonesOutput } from "@repo/contracts/account-milestones-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-account-milestones-candidate"),
  packId: "work-account-milestones",
  packVersion: "2.0.0",
  expectedStableIds: ["S023"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildAccountMilestonesCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S023",
      evalSuiteId: "S023",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S023-account-planning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AccountMilestonesInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AccountMilestonesOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "account-planning", version: "2.0.0", capability_id: "WX-WORK-S023", metadata: { work } };
    const instructions = [
      "# S023 offline account milestone review",
      "Call review(input) in scripts/review.cjs to check a synthetic milestone graph.",
      "Report open prerequisites and role evidence gaps without updating account plans.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "account-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
