import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BrandTerminologyInput, BrandTerminologyOutput } from "@repo/contracts/brand-terminology-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-brand-terminology-candidate"),
  packId: "work-brand-terminology",
  packVersion: "0.1.0",
  expectedStableIds: ["S045"],
  pendingReviewIds: ["S045"],
};

export const buildBrandTerminologyCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S045",
      evalSuiteId: "S045",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S045-brand-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BrandTerminologyInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BrandTerminologyOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "brand-review", version: "0.1.0", capability_id: "WX-WORK-S045", metadata: { work } };
    const instructions = [
      "# S045 synthetic brand terminology review",
      "Call review(input) in scripts/review.cjs for channel-specific en-US terminology checks on synthetic content.",
      "Require a frozen text digest and explicitly supplied style guide. Report required or avoided tokens with first-occurrence UTF-16 offsets.",
      "Only assess terminology. A matching report still requires human review and does not approve publication.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "brand-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
