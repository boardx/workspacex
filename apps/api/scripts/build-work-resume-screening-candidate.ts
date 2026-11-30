import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ResumeScreeningCandidateInput, ResumeScreeningCandidateOutput } from "@repo/contracts/resume-screening-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-resume-screening-candidate", import.meta.url)),
  packId: "work-resume-screening",
  packVersion: "0.1.0",
  expectedStableIds: ["S129"],
  pendingReviewIds: ["S129"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S129",
      evalSuiteId: "S129",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S129-resume-screening.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "human-resources/skills/recruiting-pipeline/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-ai-governance/examples/governing-an-ai-resume-screening-tool-rollout.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ResumeScreeningCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ResumeScreeningCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "resume-screening", version: "0.1.0", capability_id: "WX-WORK-S129", metadata: { work } };
    const instructions = [
      "# S129 synthetic screening workflow packet check",
      "Validate synthetic fixtures and call checkScreeningWorkflowPacket(input) in scripts/review.cjs.",
      "Verify that generic workflow materials match the expected coordinates and can be inspected.",
      "Use generic process records only. Do not accept resumes, rank people or recommend decisions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "resume-screening/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
