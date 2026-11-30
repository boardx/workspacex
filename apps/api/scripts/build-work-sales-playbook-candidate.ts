import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SalesPlaybookInput, SalesPlaybookOutput } from "@repo/contracts/sales-playbook-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sales-playbook-candidate"),
  packId: "work-sales-playbook",
  packVersion: "0.1.0",
  expectedStableIds: ["S037"],
  pendingReviewIds: ["S037"],
};

export const buildSalesPlaybookCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S037",
      evalSuiteId: "S037",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S037-sales-enablement.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SalesPlaybookInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SalesPlaybookOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sales-enablement", version: "0.1.0", capability_id: "WX-WORK-S037", metadata: { work } };
    const instructions = [
      "# S037 offline sales playbook coverage",
      "Call review(input) in scripts/review.cjs to match synthetic objections to declared training material.",
      "Surface missing objection context or training material before human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sales-enablement/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
