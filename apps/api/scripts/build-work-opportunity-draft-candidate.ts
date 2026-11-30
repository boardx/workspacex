import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OpportunityDraftCandidateInput, OpportunityDraftCandidateOutput } from "@repo/contracts/opportunity-draft-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-opportunity-draft-candidate"),
  packId: "work-opportunity-draft",
  packVersion: "0.1.0",
  expectedStableIds: ["S029"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildOpportunityDraftCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S029",
      evalSuiteId: "S029",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S029-opportunity-update.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OpportunityDraftCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OpportunityDraftCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "opportunity-update", version: "1.0.1", capability_id: "WX-WORK-S029", metadata: { work } };
    const instructions = [
      "# S029 synthetic offline opportunity change draft",
      "Validate the structured synthetic fixture and call draft(input) in scripts/draft.cjs.",
      "Compare declared close date and next-step proposals to the offline baseline. Retain evidence and expose invalid, stale, conflicting and no-op proposals.",
      "The caller-supplied baseline never yields writable changes. This package does not query or modify a CRM, authorize an approval, or contact anyone.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "opportunity-update/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
