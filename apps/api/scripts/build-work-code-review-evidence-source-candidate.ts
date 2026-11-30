import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundCodeReviewEvidenceInput, BoundCodeReviewEvidenceOutput } from "@repo/contracts/code-review-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-code-review-evidence-source-candidate"),
  packId: "work-code-review-evidence",
  packVersion: "0.2.0",
  expectedStableIds: ["S175"],
  pendingReviewIds: ["S175"],
};

export const buildBoundCodeReviewEvidenceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S175",
      evalSuiteId: "S175",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S175-code-review.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundCodeReviewEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundCodeReviewEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "code-review", version: "0.2.0", capability_id: "WX-WORK-S175", metadata: { work } };
    const instructions = [
      "# S175 functional code review evidence draft",
      "The worker passes current authorized revision and synthetic functional-check artifacts to scripts/trace.cjs.",
      "Keep exact revision and result references and distinguish missing, stale and failed checks. Leave the review decision to a human.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "code-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
