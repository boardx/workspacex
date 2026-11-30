import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OnboardingCandidateInput, OnboardingCandidateOutput } from "@repo/contracts/onboarding-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-onboarding-candidate", import.meta.url)),
  packId: "work-onboarding",
  packVersion: "0.1.0",
  expectedStableIds: ["S133"],
  pendingReviewIds: ["S133"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S133",
      evalSuiteId: "S133",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S133-onboarding.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "human-resources/skills/onboarding/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-onboarding/SKILL.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OnboardingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OnboardingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "onboarding", version: "0.1.0", capability_id: "WX-WORK-S133", metadata: { work } };
    const instructions = [
      "# S133 synthetic orientation material review",
      "Validate a bounded synthetic program fixture and call prepareOrientationMaterials(input) in scripts/review.cjs.",
      "Review material and steward gaps against the exact declared policy, including dependencies between phases.",
      "Return a checklist only. Do not make employment decisions, provision accounts, schedule or contact participants.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "onboarding/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
