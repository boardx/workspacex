import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataStorytellingInput, DataStorytellingOutput } from "@repo/contracts/data-storytelling-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-storytelling-candidate"),
  packId: "work-data-storytelling",
  packVersion: "0.1.0",
  expectedStableIds: ["S172"],
};

export const buildDataStorytellingCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(DataStorytellingInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataStorytellingOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-storytelling", version: "0.1.0", capability_id: "WX-WORK-S172", metadata: { work } };
    const instructions = [
      "# S172 internal synthetic observation draft",
      "Call draft(input) in scripts/story.cjs for a bounded synthetic ad-hoc observation list.",
      "Retain observation anchors and omissions. Use only preliminary observations and a no-conclusion governing message.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-storytelling/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
