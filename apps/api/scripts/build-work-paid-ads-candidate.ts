import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PaidAdsCandidateInput, PaidAdsCandidateOutput } from "@repo/contracts/paid-ads-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-paid-ads-candidate", import.meta.url)),
  packId: "work-paid-ads",
  packVersion: "0.1.0",
  expectedStableIds: ["S056"],
  pendingReviewIds: ["S056"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S056",
      evalSuiteId: "S056",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S056-paid-ads.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/ads/SKILL.md",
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
      inputSchema: zodToJsonSchema(PaidAdsCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PaidAdsCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "paid-ads", version: "0.1.0", capability_id: "WX-WORK-S056", metadata: { work } };
    const instructions = [
      "# S056 synthetic paid campaign envelope",
      "Validate a bounded synthetic fixture and call reconcileCampaignEnvelope(input) in scripts/reconcile.cjs.",
      "Keep the reserve, currency, planned units and evidence gaps explicit. Never substitute zero for unknown amounts.",
      "Return a human review draft only. Do not spend, publish or contact a provider.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "paid-ads/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
