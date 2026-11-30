import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BrandCopyReviewInput, BrandCopyReviewOutput } from "@repo/contracts/brand-copy-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-brand-copy-review-candidate"),
  packId: "work-brand-copy-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S046"],
  pendingReviewIds: ["S046"],
};

export const buildBrandCopyReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S046",
      evalSuiteId: "S046",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S046-brand-guidelines.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BrandCopyReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BrandCopyReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "brand-guidelines", version: "0.1.0", capability_id: "WX-WORK-S046", metadata: { work } };
    const instructions = [
      "# S046 offline brand copy review",
      "Call check(input) in scripts/check.cjs to apply evidence-backed exact-case term rules to synthetic copy.",
      "Report whole-term frequency, missing source and rule violations for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "brand-guidelines/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
