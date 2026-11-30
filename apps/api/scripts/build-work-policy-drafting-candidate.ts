import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PolicyDraftingCandidateInput, PolicyDraftingCandidateOutput } from "@repo/contracts/policy-drafting-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-policy-drafting-candidate"),
  packId: "work-policy-drafting",
  packVersion: "0.1.0",
  expectedStableIds: ["S111"],
  pendingReviewIds: ["S111"],
};

export const buildPolicyDraftingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S111",
      evalSuiteId: "S111",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S111-policy-drafting.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PolicyDraftingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PolicyDraftingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "policy-drafting", version: "0.1.0", capability_id: "WX-WORK-S111", metadata: { work } };
    const instructions = [
      "# S111 synthetic policy draft assembly",
      "Call assemble(input) in scripts/draft.cjs with fixed synthetic baseline text and source-anchored proposed language.",
      "Check policy identity, jurisdiction and baseline version. Require the exact old text digest before replacement and preserve untouched language.",
      "Return a draft for human review. Do not infer policy or publish changes.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "policy-drafting/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
