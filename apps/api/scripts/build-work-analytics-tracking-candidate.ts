import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AnalyticsTrackingCandidateInput, AnalyticsTrackingCandidateOutput } from "@repo/contracts/analytics-tracking-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-analytics-tracking-candidate", import.meta.url)),
  packId: "work-analytics-tracking",
  packVersion: "0.1.0",
  expectedStableIds: ["S059"],
  pendingReviewIds: ["S059"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S059",
      evalSuiteId: "S059",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S059-analytics-tracking.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/conversion-tracking/SKILL.md",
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
      inputSchema: zodToJsonSchema(AnalyticsTrackingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AnalyticsTrackingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "analytics-tracking", version: "0.1.0", capability_id: "WX-WORK-S059", metadata: { work } };
    const instructions = [
      "# S059 synthetic event contract verification",
      "Validate bounded synthetic fixtures and call verifyTrackingFixtures(input) in scripts/verify.cjs.",
      "Keep field-level mismatches, undeclared events and incomplete fixture coverage visible.",
      "Return a draft review only. Do not deploy instrumentation, access providers or collect real events.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "analytics-tracking/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
