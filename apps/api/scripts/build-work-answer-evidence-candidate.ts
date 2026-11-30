import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AnswerEvidenceInput, AnswerEvidenceOutput } from "@repo/contracts/answer-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-answer-evidence-candidate"),
  packId: "work-answer-evidence",
  packVersion: "0.1.0",
  expectedStableIds: ["S048"],
  pendingReviewIds: ["S048"],
};

export const buildAnswerEvidenceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S048",
      evalSuiteId: "S048",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S048-ai-search-optimization.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AnswerEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AnswerEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "ai-search-optimization", version: "0.1.0", capability_id: "WX-WORK-S048", metadata: { work } };
    const instructions = [
      "# S048 offline short-answer source checks",
      "Call check(input) in scripts/check.cjs with bounded synthetic answer and source excerpts.",
      "Verify exact quote location in the declared source revision for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "ai-search-optimization/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
