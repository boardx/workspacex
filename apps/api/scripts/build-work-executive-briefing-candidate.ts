import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ExecutiveBriefingCandidateInput, ExecutiveBriefingCandidateOutput, ExecutiveBriefingMachineCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-executive-briefing-candidate"),
  packId: "work-executive-briefing",
  packVersion: "0.1.0",
  expectedStableIds: ["S020"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

const machineSpec: WorkContentPackSpec = {
  ...spec,
  root: resolve(dirname(scriptPath), "../../../skills/work-executive-briefing-schema-candidate"),
  packVersion: "0.2.0",
};

const budgetSpec: WorkContentPackSpec = {
  ...spec,
  root: resolve(dirname(scriptPath), "../../../skills/work-executive-briefing-budget-candidate"),
  packVersion: "0.3.0",
};

export const buildExecutiveBriefingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  const budgetCandidate = process.argv.includes("--budget-candidate");
  const machineCompatible = process.argv.includes("--machine-compatible") || budgetCandidate;
  const selectedPack = budgetCandidate ? budgetSpec : machineCompatible ? machineSpec : spec;
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S020",
      evalSuiteId: "S020",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S020-executive-briefing.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ExecutiveBriefingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(machineCompatible ? ExecutiveBriefingMachineCandidateOutput : ExecutiveBriefingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "executive-briefing", version: budgetCandidate ? "1.0.3" : machineCompatible ? "1.0.2" : "1.0.1", capability_id: "WX-WORK-S020", metadata: { work } };
    const instructions = [
      "# S020 preliminary executive briefing candidate",
      "Call brief(input) in scripts/brief.cjs for self or team audited-claim drafts. Preserve claim IDs and required caveats.",
      "Direct chat renders unverified preliminary material with no BLUF. Workflow requires verified report access that this candidate does not provide.",
      ...(budgetCandidate ? ["Select eligible points in source order that fit the required notice and caveats; never trim those caveats."] : []),
      "Reject unsupported input without producing a brief. This candidate does not publish, distribute or approve any brief.",
    ].join("\n\n");
    writeFileSync(resolve(selectedPack.root, "executive-briefing/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(selectedPack);
  }
}
