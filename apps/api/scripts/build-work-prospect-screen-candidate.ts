import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ProspectScreenCandidateInput, ProspectScreenCandidateOutput } from "@repo/contracts/prospect-screen-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-prospect-screen-candidate", import.meta.url)),
  packId: "work-prospect-screen",
  packVersion: "0.1.0",
  expectedStableIds: ["S024"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S024",
      evalSuiteId: "S024",
      domain: "Sales",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S024-prospecting.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ProspectScreenCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ProspectScreenCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "prospecting", version: "1.0.1", capability_id: "WX-WORK-S024", metadata: { work } };
    const instructions = [
      "# S024 synthetic company candidate review",
      "Validate synthetic records and call reviewProspectScreen(input) in scripts/review.cjs.",
      "Consolidate same-domain records and check suppression before review.",
      "Return a review worksheet. Do not route, assign or contact organizations or write CRM.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "prospecting/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
