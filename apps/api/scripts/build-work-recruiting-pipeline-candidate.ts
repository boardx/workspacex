import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RecruitingPipelineCandidateInput, RecruitingPipelineCandidateOutput } from "@repo/contracts/recruiting-pipeline-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-recruiting-pipeline-candidate"),
  packId: "work-recruiting-pipeline",
  packVersion: "0.1.0",
  expectedStableIds: ["S131"],
  pendingReviewIds: ["S131"],
};

export const buildRecruitingPipelineCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S131",
      evalSuiteId: "S131",
      domain: "People & HR",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S131-recruiting-pipeline.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RecruitingPipelineCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RecruitingPipelineCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "recruiting-pipeline", version: "0.1.0", capability_id: "WX-WORK-S131", metadata: { work } };
    const instructions = [
      "# S131 synthetic aggregate recruiting pipeline review",
      "Call inspect(input) in scripts/inspect.cjs with synthetic aggregate stage counts and supplied operational targets.",
      "Reconcile opening plus entries against exits plus closing and only compare median timing for recorded completions.",
      "Return operations-only findings. Do not evaluate or select individuals.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "recruiting-pipeline/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
