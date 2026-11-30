import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { EvidenceGapStoryInput, EvidenceGapStoryOutput } from "@repo/contracts/data-storytelling-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-storytelling-evidence-candidate"),
  packId: "work-data-storytelling",
  packVersion: "0.2.0",
  expectedStableIds: ["S172"],
};

export const buildEvidenceGapStoryCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S172",
      evalSuiteId: "S172",
      domain: "Data",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S172-data-storytelling.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(EvidenceGapStoryInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(EvidenceGapStoryOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-storytelling", version: "0.2.0", capability_id: "WX-WORK-S172", metadata: { work } };
    const instructions = [
      "# S172 linked evidence gap narrative",
      "Call draft(input) in scripts/story.cjs only for a server-resolved linked S171 review and S063 gap report.",
      "Retain unresolved identifiers and exact receipts. Render only a no-conclusion statement.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-storytelling/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
