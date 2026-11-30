import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PolicyQaCandidateInput, PolicyQaCandidateOutput } from "@repo/contracts/policy-qa-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-policy-qa-candidate", import.meta.url)),
  packId: "work-policy-qa",
  packVersion: "0.1.0",
  expectedStableIds: ["S127"],
  pendingReviewIds: ["S127"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S127",
      evalSuiteId: "S127",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S127-policy-q-and-a.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "human-resources/skills/policy-lookup/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-policy-management/SKILL.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PolicyQaCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PolicyQaCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "policy-qa", version: "0.1.0", capability_id: "WX-WORK-S127", metadata: { work } };
    const instructions = [
      "# S127 synthetic internal documentation Q&A",
      "Validate synthetic fixtures and call answerDocumentationQuestion(input) in scripts/review.cjs.",
      "Read the exact locale and edition of a synthetic documentation answer.",
      "Return a documentation answer only. Do not decide individual eligibility, personnel matters or legal obligations.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "policy-qa/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
