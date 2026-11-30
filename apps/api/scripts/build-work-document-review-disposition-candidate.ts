import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DocumentReviewDispositionInput, DocumentReviewDispositionOutput } from "@repo/contracts/document-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-document-review-disposition-candidate"),
  packId: "work-document-review",
  packVersion: "0.3.0",
  expectedStableIds: ["S014"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDocumentReviewDispositionCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(DocumentReviewDispositionInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DocumentReviewDispositionOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "document-review", version: "2.1.0", capability_id: "WX-WORK-S014", metadata: { work } };
    const instructions = [
      "# S014 synthetic exact-text document review",
      "Call review(input) in scripts/review.cjs with server-bound document lines and a versioned standard. Preserve source locators and pending review.",
      "The digest is SHA-256 of the UTF-8 JSON serialization of [expectedBlockIds, blocks].",
      "Keep exact evidence or an absence marker and preserve the standard's required severity. Compute only an explicit-criteria disposition. Refuse insufficient coverage or missing standards. The candidate remains pending review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "document-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
