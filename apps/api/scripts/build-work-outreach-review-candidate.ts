import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OutreachReviewInput, OutreachReviewOutput } from "@repo/contracts/outreach-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-outreach-review-candidate"),
  packId: "work-outreach-review",
  packVersion: "2.0.0",
  expectedStableIds: ["S026"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildOutreachReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S026",
      evalSuiteId: "S026",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S026-outreach.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OutreachReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OutreachReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "outreach", version: "2.0.0", capability_id: "WX-WORK-S026", metadata: { work } };
    const instructions = [
      "# S026 offline outreach sequence review",
      "Call review(input) in scripts/review.cjs to check a synthetic sequence against a fixture policy state.",
      "Preserve policy refusal and missing cited hooks. Return readiness for a human reviewer only.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "outreach/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
