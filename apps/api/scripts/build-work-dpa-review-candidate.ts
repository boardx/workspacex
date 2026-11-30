import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DpaReviewCandidateInput, DpaReviewCandidateOutput } from "@repo/contracts/dpa-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-dpa-review-candidate"),
  packId: "work-dpa-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S106"],
  pendingReviewIds: ["S106"],
};

export const buildDpaReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S106",
      evalSuiteId: "S106",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S106-dpa-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DpaReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DpaReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "dpa-review", version: "0.1.0", capability_id: "WX-WORK-S106", metadata: { work } };
    const instructions = [
      "# S106 synthetic data processing agreement comparison",
      "Call compare(input) in scripts/compare.cjs with synthetic declared processing flows and a fixed jurisdiction checklist.",
      "Compare receiving region, retention and deletion evidence. Keep missing and competing declarations unresolved and cite their anchors.",
      "Block a mismatched jurisdiction overlay without quotations. Return review evidence only and wait for a human decision.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "dpa-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
