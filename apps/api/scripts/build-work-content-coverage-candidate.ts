import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ContentCoverageInput, ContentCoverageOutput } from "@repo/contracts/content-coverage-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-content-coverage-candidate"),
  packId: "work-content-coverage",
  packVersion: "0.1.0",
  expectedStableIds: ["S042"],
  pendingReviewIds: ["S042"],
};

export const buildContentCoverageCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S042",
      evalSuiteId: "S042",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S042-content-strategy.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ContentCoverageInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ContentCoverageOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "content-strategy", version: "0.1.0", capability_id: "WX-WORK-S042", metadata: { work } };
    const instructions = [
      "# S042 offline editorial coverage",
      "Call coverage(input) in scripts/coverage.cjs to map synthetic editorial assets to audience, stage and topic needs.",
      "Identify evidence gaps, unverified assets, and coverage overlap for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "content-strategy/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
