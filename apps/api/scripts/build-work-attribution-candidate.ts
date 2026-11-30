import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AttributionCandidateInput, AttributionCandidateOutput } from "@repo/contracts/attribution-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-attribution-candidate", import.meta.url)),
  packId: "work-attribution",
  packVersion: "0.1.0",
  expectedStableIds: ["S058"],
  pendingReviewIds: ["S058"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S058",
      evalSuiteId: "S058",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S058-attribution.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/analytics/SKILL.md",
        commit: "2bf95edb4ebd37198ab7fd18b99ba95c2145ec64",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "AgriciDaniel/claude-seo",
        path: "extensions/posthog/skills/seo-posthog/SKILL.md",
        commit: "5d7d85ef32ade08dd4265cb678af8357ca6e6098",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AttributionCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AttributionCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "attribution", version: "0.1.0", capability_id: "WX-WORK-S058", metadata: { work } };
    const instructions = [
      "# S058 synthetic touchpoint attribution",
      "Validate the bounded synthetic conversion and touchpoint fixture and call allocateAttribution(input) in scripts/allocate.cjs.",
      "Apply the declared last-touch model, keep unresolved events visible, and reconcile each conversion once.",
      "The output is an accounting draft for review, not a causal measurement or an instruction to change campaigns.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "attribution/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
