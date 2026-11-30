import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { InterviewPrepCandidateInput, InterviewPrepCandidateOutput } from "@repo/contracts/interview-prep-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-interview-prep-candidate", import.meta.url)),
  packId: "work-interview-prep",
  packVersion: "0.1.0",
  expectedStableIds: ["S130"],
  pendingReviewIds: ["S130"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S130",
      evalSuiteId: "S130",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S130-interview-prep.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "human-resources/skills/interview-prep/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-interviewing/SKILL.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(InterviewPrepCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(InterviewPrepCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "interview-prep", version: "0.1.0", capability_id: "WX-WORK-S130", metadata: { work } };
    const instructions = [
      "# S130 synthetic interview format readiness",
      "Validate synthetic fixtures and call reviewInterviewFormat(input) in scripts/review.cjs.",
      "Compare format duration and fixed reference material coverage.",
      "Return a shared format review only. Do not schedule interviews, select candidates or score people.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "interview-prep/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
