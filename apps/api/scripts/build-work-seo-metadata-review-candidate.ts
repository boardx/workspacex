import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SeoMetadataReviewInput, SeoMetadataReviewOutput } from "@repo/contracts/seo-metadata-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-seo-metadata-review-candidate"),
  packId: "work-seo-metadata-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S047"],
  pendingReviewIds: ["S047"],
};

export const buildSeoMetadataReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S047",
      evalSuiteId: "S047",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S047-seo-audit.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SeoMetadataReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SeoMetadataReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "seo-audit", version: "0.1.0", capability_id: "WX-WORK-S047", metadata: { work } };
    const instructions = [
      "# S047 offline SEO metadata coverage",
      "Call audit(input) in scripts/audit.cjs with sourced synthetic page metadata observations.",
      "Report duplicate metadata and distinguish observed empty from unavailable values.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "seo-audit/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
