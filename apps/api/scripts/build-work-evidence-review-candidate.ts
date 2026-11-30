import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticEvidenceReviewInput, SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-evidence-review-candidate"),
  packId: "work-evidence-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S171"],
  passSections: ["## 第一阶段"],
};

export const buildEvidenceReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S171",
      evalSuiteId: "S171",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S171-evidence-review.md",
        commit: "cc982b5d4edec83a0e8209a6eda9fd1a874eff5c",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticEvidenceReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticEvidenceReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "evidence-review", version: "1.0.1", capability_id: "WX-WORK-S171", metadata: { work } };
    const instructions = [
      "# S171 synthetic descriptive comparison candidate",
      "Validate structured synthetic input and call review(request) from scripts/review.cjs.",
      "Only compare synthetic metric records with the same metric, scope, period and unit. A differing numeric value contradicts the test claim.",
      "The caller must verify each verbatim locator through the authorized source reader before queuing. Input digests and labels grant no authorization.",
      "All claims remain insufficient with wording omit until independent source appraisal. Do not present synthetic comparison as an independent or formal S171 review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "evidence-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
