import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OrganizationalResearchPlanInput, OrganizationalResearchPlanOutput } from "@repo/contracts/organizational-research-plan-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-organizational-research-plan-candidate"),
  packId: "work-organizational-research-plan",
  packVersion: "0.1.0",
  expectedStableIds: ["S170"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildOrganizationalResearchPlanCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S170",
      evalSuiteId: "S170",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S170-scientific-research-planning.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OrganizationalResearchPlanInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OrganizationalResearchPlanOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "scientific-research-planning", version: "1.0.1", capability_id: "WX-WORK-S170", metadata: { work } };
    const instructions = [
      "# S170 synthetic organizational desk-study framing",
      "Call framePlan(input) in scripts/frame.cjs with a bounded fictional organizational decision and explicit comparison slots.",
      "Open slots require clarification. Complete slots specify a descriptive comparison over matching internal system records.",
      "This draft does not collect evidence, freeze an approved plan, or design clinical or experimental research.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "scientific-research-planning/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
