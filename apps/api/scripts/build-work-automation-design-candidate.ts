import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AutomationDesignInput, AutomationDesignOutput } from "@repo/contracts/automation-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-automation-design-candidate"),
  packId: "work-automation-design",
  packVersion: "0.1.0",
  expectedStableIds: ["S185"],
  pendingReviewIds: ["S185"],
};

export const buildAutomationDesignCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(AutomationDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AutomationDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "automation-design", version: "0.1.0", capability_id: "WX-WORK-S185", metadata: { work } };
    const instructions = [
      "# S185 human automation governance outline",
      "Call outline(input) in scripts/outline.cjs with bounded synthetic decision references and proposed roles.",
      "Check evidence and proposal alignment, flag owner-reviewer conflicts, and leave every decision to a human.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "automation-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
