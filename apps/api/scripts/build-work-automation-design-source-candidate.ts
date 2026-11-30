import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundAutomationDesignInput, BoundAutomationDesignOutput } from "@repo/contracts/automation-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-automation-design-source-candidate"),
  packId: "work-automation-design",
  packVersion: "0.2.0",
  expectedStableIds: ["S185"],
  pendingReviewIds: ["S185"],
};

export const buildBoundAutomationDesignCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S185",
      evalSuiteId: "S185",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S185-automation-design.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundAutomationDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundAutomationDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "automation-design", version: "0.2.0", capability_id: "WX-WORK-S185", metadata: { work } };
    const instructions = [
      "# S185 human automation governance outline",
      "The worker passes authorized current synthetic outline and decision-reference files to scripts/outline.cjs.",
      "Check evidence and proposal alignment, flag owner-reviewer conflicts, and leave every decision to a human.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "automation-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
