import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataProfileCandidateInput, DataProfileCandidateOutput } from "@repo/contracts/data-profile-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-data-profile-candidate", import.meta.url)),
  packId: "work-data-profile",
  packVersion: "0.1.0",
  expectedStableIds: ["S157"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S157",
      evalSuiteId: "S157",
      domain: "Data",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S157-data-exploration.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DataProfileCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DataProfileCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-exploration", version: "1.0.1", capability_id: "WX-WORK-S157", metadata: { work } };
    const instructions = [
      "# S157 synthetic descriptive profile",
      "Validate synthetic records and call reviewDataProfile(input) in scripts/review.cjs.",
      "Report aggregate numeric quality and disclose unverified grain for a sample.",
      "Return aggregate diagnostics only, skipping small cells. Do not make causal or inferential findings.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "data-exploration/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
