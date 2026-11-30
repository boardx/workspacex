import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { JobDescriptionCandidateInput, JobDescriptionCandidateOutput } from "@repo/contracts/job-description-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-job-description-candidate", import.meta.url)),
  packId: "work-job-description",
  packVersion: "0.1.0",
  expectedStableIds: ["S128"],
  pendingReviewIds: ["S128"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S128",
      evalSuiteId: "S128",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S128-job-description-builder.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "small-business/skills/job-post-builder/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-job-description/SKILL.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(JobDescriptionCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(JobDescriptionCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "job-description", version: "0.1.0", capability_id: "WX-WORK-S128", metadata: { work } };
    const instructions = [
      "# S128 synthetic job-description draft",
      "Validate synthetic fixtures and call assembleDescription(input) in scripts/review.cjs.",
      "Assemble only exact, non-conflicting provided sections.",
      "Return an internal draft only. Do not publish, assess people or add missing claims.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "job-description/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
