import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { LifecycleEmailCandidateInput, LifecycleEmailCandidateOutput } from "@repo/contracts/lifecycle-email-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-lifecycle-email-candidate", import.meta.url)),
  packId: "work-lifecycle-email",
  packVersion: "0.1.0",
  expectedStableIds: ["S055"],
  pendingReviewIds: ["S055"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S055",
      evalSuiteId: "S055",
      domain: "Marketing & Growth",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S055-lifecycle-email.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "coreyhaines31/marketingskills",
        path: "skills/emails/SKILL.md",
        commit: "2bf95edb4ebd37198ab7fd18b99ba95c2145ec64",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "AgriciDaniel/claude-seo",
        path: "skills/seo-content/SKILL.md",
        commit: "5d7d85ef32ade08dd4265cb678af8357ca6e6098",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(LifecycleEmailCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(LifecycleEmailCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "lifecycle-email", version: "0.1.0", capability_id: "WX-WORK-S055", metadata: { work } };
    const instructions = [
      "# S055 synthetic lifecycle sequence review",
      "Validate bounded fixture stages and cases and call reviewLifecycleSequence(input) in scripts/review.cjs.",
      "Separate eligible draft-stage references, suppressed cases and unknown evidence.",
      "Return metadata for human review only. Do not acquire recipients, schedule, send or contact providers.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "lifecycle-email/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
