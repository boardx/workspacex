import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MemoEvidenceInput, MemoEvidenceOutput } from "@repo/contracts/memo-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-memo-evidence-candidate"),
  packId: "work-memo-evidence",
  packVersion: "0.1.0",
  expectedStableIds: ["S098"],
  pendingReviewIds: ["S098"],
};

export const buildMemoEvidenceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S098",
      evalSuiteId: "S098",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S098-investment-memo.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MemoEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MemoEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "investment-memo", version: "0.1.0", capability_id: "WX-WORK-S098", metadata: { work } };
    const instructions = [
      "# S098 offline investment memo evidence readiness",
      "Call check(input) in scripts/check.cjs to inventory annotated synthetic memo citations.",
      "Report missing and conflicting evidence by fixed section for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "investment-memo/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
