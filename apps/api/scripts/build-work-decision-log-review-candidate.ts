import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DecisionLogReviewCandidateInput, DecisionLogReviewCandidateOutput } from "@repo/contracts/decision-log-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-decision-log-review-candidate"),
  packId: "work-decision-log-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S197"],
  pendingReviewIds: ["S197"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildDecisionLogReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S197",
      evalSuiteId: "S197",
      domain: "Executive",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S197-decision-logging.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DecisionLogReviewCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(DecisionLogReviewCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "decision-logging", version: "1.0.1", capability_id: "WX-WORK-S197", metadata: { work } };
    const instructions = [
      "# S197 provisional decision log review candidate",
      "Call review(input) in scripts/review.cjs with an exact synthetic decision log and server reference date.",
      "Report only active date-triggered items at or before the reference date; record event and missing trigger gaps.",
      "Read-only proposal. No new decisions, approvals, log updates, event inference or notifications.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "decision-logging/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
