import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ImageMetadataInput, ImageMetadataOutput } from "@repo/contracts/image-metadata-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-image-metadata-candidate"),
  packId: "work-image-metadata",
  packVersion: "0.1.0",
  expectedStableIds: ["S052"],
  pendingReviewIds: ["S052"],
};

export const buildImageMetadataCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S052",
      evalSuiteId: "S052",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S052-image-seo.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ImageMetadataInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ImageMetadataOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "image-seo", version: "0.1.0", capability_id: "WX-WORK-S052", metadata: { work } };
    const instructions = [
      "# S052 offline image metadata review",
      "Call review(input) in scripts/review.cjs to check synthetic image alt attributes and payload budgets.",
      "Retain unknown observations for a human reviewer.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "image-seo/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
