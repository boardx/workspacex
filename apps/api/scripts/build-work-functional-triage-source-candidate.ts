import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundFunctionalTriageInput, BoundFunctionalTriageOutput } from "@repo/contracts/functional-triage-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-functional-triage-source-candidate"),
  packId: "work-functional-triage",
  packVersion: "0.2.0",
  expectedStableIds: ["S176"],
  pendingReviewIds: ["S176"],
};

export const buildBoundFunctionalTriageCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S176",
      evalSuiteId: "S176",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S176-debugging.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundFunctionalTriageInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundFunctionalTriageOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "debugging", version: "0.2.0", capability_id: "WX-WORK-S176", metadata: { work } };
    const instructions = [
      "# S176 offline functional observation triage",
      "The worker supplies exact authorized synthetic baseline and candidate observation files to scripts/triage.cjs.",
      "Keep evidence references, compare only provided functional observations, and leave cause undetermined.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "debugging/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
