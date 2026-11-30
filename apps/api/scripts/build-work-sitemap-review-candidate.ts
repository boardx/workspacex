import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SitemapReviewInput, SitemapReviewOutput } from "@repo/contracts/sitemap-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sitemap-review-candidate"),
  packId: "work-sitemap-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S051"],
  pendingReviewIds: ["S051"],
};

export const buildSitemapReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S051",
      evalSuiteId: "S051",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S051-sitemap-optimization.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SitemapReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SitemapReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sitemap-optimization", version: "0.1.0", capability_id: "WX-WORK-S051", metadata: { work } };
    const instructions = [
      "# S051 offline sitemap review",
      "Call review(input) in scripts/review.cjs to compare declared synthetic page properties and sitemap entries.",
      "Distinguish known exclusions, omissions, duplicate declarations and observations that are still incomplete.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sitemap-optimization/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
