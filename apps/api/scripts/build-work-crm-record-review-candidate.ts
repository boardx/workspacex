import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CrmRecordReviewInput, CrmRecordReviewOutput } from "@repo/contracts/crm-record-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-crm-record-review-candidate"),
  packId: "work-crm-record-review",
  packVersion: "2.0.0",
  expectedStableIds: ["S034"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildCrmRecordReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S034",
      evalSuiteId: "S034",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S034-crm-hygiene.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CrmRecordReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CrmRecordReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "crm-hygiene", version: "2.0.0", capability_id: "WX-WORK-S034", metadata: { work } };
    const instructions = [
      "# S034 offline CRM record review",
      "Call review(input) in scripts/review.cjs to check a synthetic opportunity snapshot.",
      "Report open-field gaps and quarantine duplicate keys without proposing account mutations.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "crm-hygiene/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
