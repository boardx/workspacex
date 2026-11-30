import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PilotPriorityInput, PilotPriorityOutput } from "@repo/contracts/pilot-priority-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-pilot-priority-candidate"),
  packId: "work-pilot-priority",
  packVersion: "1.0.2",
  expectedStableIds: ["S156"],
  pendingReviewIds: ["S156"],
};

export const buildPilotPriorityCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S156",
      evalSuiteId: "S156",
      domain: "Operations",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S156-continuous-improvement.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PilotPriorityInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PilotPriorityOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "continuous-improvement", version: "1.0.2", capability_id: "WX-WORK-S156", metadata: { work } };
    const instructions = [
      "# S156 offline pilot priority planning",
      "Call plan(input) in scripts/plan.cjs to rank rooted synthetic proposals.",
      "Preserve unknown inputs and report planning slots without authorizing trials.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "continuous-improvement/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
