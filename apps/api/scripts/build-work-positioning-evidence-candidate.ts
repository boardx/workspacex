import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PositioningEvidenceInput, PositioningEvidenceOutput } from "@repo/contracts/positioning-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-positioning-evidence-candidate"),
  packId: "work-positioning-evidence",
  packVersion: "0.1.0",
  expectedStableIds: ["S040"],
  pendingReviewIds: ["S040"],
};

export const buildPositioningEvidenceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S040",
      evalSuiteId: "S040",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S040-gtm-positioning.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PositioningEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PositioningEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "gtm-positioning", version: "0.1.0", capability_id: "WX-WORK-S040", metadata: { work } };
    const instructions = [
      "# S040 offline positioning evidence review",
      "Call evaluate(input) in scripts/evaluate.cjs to reconcile explicitly attributed synthetic positioning evidence.",
      "Preserve contrary and unaligned evidence. The draft does not approve claims.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "gtm-positioning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
