import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ProblemFramingCandidateInput, ProblemFramingCandidateOutput } from "@repo/contracts/problem-framing-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-problem-framing-candidate"),
  packId: "work-problem-framing",
  packVersion: "0.1.0",
  expectedStableIds: ["S064"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildProblemFramingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S064",
      evalSuiteId: "S064",
      domain: "Product & Design",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S064-problem-framing.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ProblemFramingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ProblemFramingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "problem-framing", version: "1.2.0", capability_id: "WX-WORK-S064", metadata: { work } };
    const instructions = [
      "# S064 structured synthetic problem framing",
      "Validate the structured synthetic fixture and call frame(input) in scripts/frame.cjs.",
      "Keep competing problems open for selection, and require explicit boundaries, falsifiers and qualitative outcome directions.",
      "Treat supplied observations as assumptions. This slice neither extracts problems from free text nor resolves evidence, human choices, or downstream handoff.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "problem-framing/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
