import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CodeReviewEvidenceInput, CodeReviewEvidenceOutput } from "@repo/contracts/code-review-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-code-review-evidence-candidate"),
  packId: "work-code-review-evidence",
  packVersion: "0.1.0",
  expectedStableIds: ["S175"],
  pendingReviewIds: ["S175"],
};

export const buildCodeReviewEvidenceCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(CodeReviewEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CodeReviewEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "code-review", version: "0.1.0", capability_id: "WX-WORK-S175", metadata: { work } };
    const instructions = [
      "# S175 functional code review evidence draft",
      "Call trace(input) in scripts/trace.cjs with a synthetic change and functional-check receipts.",
      "Keep exact revision and result references and distinguish missing, stale and failed checks. Leave the review decision to a human.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "code-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
