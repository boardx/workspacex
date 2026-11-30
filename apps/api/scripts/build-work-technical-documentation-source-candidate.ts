import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundTechnicalDocumentationInput, BoundTechnicalDocumentationOutput } from "@repo/contracts/technical-documentation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-technical-documentation-source-candidate"),
  packId: "work-technical-documentation",
  packVersion: "0.2.0",
  expectedStableIds: ["S179"],
  pendingReviewIds: ["S179"],
};

export const buildBoundTechnicalDocumentationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S179",
      evalSuiteId: "S179",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S179-technical-documentation.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundTechnicalDocumentationInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundTechnicalDocumentationOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "technical-documentation", version: "0.2.0", capability_id: "WX-WORK-S179", metadata: { work } };
    const instructions = [
      "# S179 internal software architecture documentation draft",
      "The worker supplies a current authorized S173 architecture draft to scripts/draft.cjs.",
      "Retain exact source versions and mark each unsupported statement unverified. Leave all verification fields for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "technical-documentation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
