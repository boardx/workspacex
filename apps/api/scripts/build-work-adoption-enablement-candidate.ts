import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AdoptionEnablementInput, AdoptionEnablementOutput } from "@repo/contracts/adoption-enablement-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-adoption-enablement-candidate"),
  packId: "work-adoption-enablement",
  packVersion: "0.1.0",
  expectedStableIds: ["S140"],
  pendingReviewIds: ["S140"],
};

export const buildAdoptionEnablementCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S140",
      evalSuiteId: "S140",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S140-ai-adoption-enablement.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AdoptionEnablementInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AdoptionEnablementOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ai-adoption-enablement", version: "0.1.0", capability_id: "WX-WORK-S140", metadata: { work } };
    const instructions = [
      "# S140 offline adoption training plan",
      "Call plan(input) in scripts/plan.cjs to check the synthetic facilitator agenda.",
      "Identify missing facilitator guides, required topics and scheduling overflow. Return only a proposed agenda for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ai-adoption-enablement/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
