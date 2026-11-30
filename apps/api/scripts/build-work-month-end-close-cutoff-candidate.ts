import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { CutoffMonthEndCloseInput, CutoffMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-month-end-close-cutoff-candidate"),
  packId: "work-month-end-close",
  packVersion: "0.4.0",
  expectedStableIds: ["S084"],
  pendingReviewIds: ["S084"],
};

export const buildCutoffMonthEndCloseCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S084",
      evalSuiteId: "S084",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S084-month-end-close.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(CutoffMonthEndCloseInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(CutoffMonthEndCloseOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "month-end-close", version: "0.4.0", capability_id: "WX-WORK-S084", metadata: { work } };
    const instructions = [
      "# S084 month-end evidence checklist",
      "Call scripts/prepare.cjs with exact authorized PBC-to-ledger and optional independently checked bank and cutoff evidence.",
      "Update only independently supported bank and cutoff controls. Other controls still require independent evidence and all decisions remain human.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "month-end-close/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
