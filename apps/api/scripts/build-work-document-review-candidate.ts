import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SyntheticDocumentReviewInput, SyntheticDocumentReviewOutput } from "@repo/contracts/document-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-document-review-candidate"),
  packId: "work-document-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S014"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDocumentReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S014",
      evalSuiteId: "S014",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S014-document-review.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SyntheticDocumentReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SyntheticDocumentReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "document-review", version: "1.0.0", capability_id: "WX-WORK-S014", metadata: { work } };
    const instructions = [
      "# S014 synthetic exact-text document review",
      "Call review(input) in scripts/review.cjs with structured synthetic parsed blocks and explicit versioned criteria.",
      "The digest is SHA-256 of the UTF-8 JSON serialization of [expectedBlockIds, blocks].",
      "Keep exact evidence or an absence marker. Refuse insufficient coverage or missing standards, and do not make a full disposition.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "document-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
