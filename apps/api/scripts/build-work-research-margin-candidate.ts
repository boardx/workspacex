import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ResearchMarginInput, ResearchMarginOutput } from "@repo/contracts/research-margin-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-research-margin-candidate"),
  packId: "work-research-margin",
  packVersion: "0.1.0",
  expectedStableIds: ["S095"],
  pendingReviewIds: ["S095"],
};

export const buildResearchMarginCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S095",
      evalSuiteId: "S095",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S095-equity-research.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ResearchMarginInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ResearchMarginOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "equity-research", version: "0.1.0", capability_id: "WX-WORK-S095", metadata: { work } };
    const instructions = [
      "# S095 offline historical research margin",
      "Call check(input) in scripts/check.cjs to calculate signed historical operating margin for synthetic samples.",
      "Retain both source references and calculate ratios only on matching period and unit bases.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "equity-research/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
