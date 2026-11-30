import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataPackBuilderInput, DataPackBuilderOutput } from "@repo/contracts/data-pack-builder-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-data-pack-builder-candidate"),
  packId: "work-data-pack-builder",
  packVersion: "0.1.0",
  expectedStableIds: ["S102"],
  pendingReviewIds: ["S102"],
};

export const buildDataPackBuilderCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S102",
      evalSuiteId: "S102",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S102-data-pack-builder.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DataPackBuilderInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataPackBuilderOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-pack-builder", version: "0.1.0", capability_id: "WX-WORK-S102", metadata: { work } };
    const instructions = [
      "# S102 synthetic data pack manifest",
      "Call buildManifest(input) in scripts/manifest.cjs with explicit exact references and bounded synthetic bytes.",
      "Check every requested version, byte length and SHA-256. Missing optional evidence stays unknown; unresolved required evidence or an exceeded budget blocks the manifest.",
      "Return only a pending human review manifest and evidence findings. Do not emit source bytes, publish or send a pack.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-pack-builder/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
