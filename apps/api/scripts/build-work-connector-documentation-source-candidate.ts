import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundConnectorDocumentationInput, BoundConnectorDocumentationOutput } from "@repo/contracts/connector-documentation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-connector-documentation-source-candidate"),
  packId: "work-connector-documentation",
  packVersion: "0.2.0",
  expectedStableIds: ["S184"],
  pendingReviewIds: ["S184"],
};

export const buildBoundConnectorDocumentationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S184",
      evalSuiteId: "S184",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S184-connector-builder.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundConnectorDocumentationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundConnectorDocumentationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "connector-builder", version: "0.2.0", capability_id: "WX-WORK-S184", metadata: { work } };
    const instructions = [
      "# S184 static connector contract documentation",
      "The worker passes an authorized current static synthetic contract to scripts/document.cjs.",
      "Report declared mappings, evidence gaps and type mismatches as draft documentation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "connector-builder/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
