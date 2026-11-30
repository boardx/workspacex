import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { KpiDesignCandidateInput, KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-kpi-design"),
  packId: "work-kpi-design",
  packVersion: "0.1.0",
  expectedStableIds: ["S162"],
  passSections: ["## 第一阶段"],
};

export const buildKpiDesignCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S162",
      evalSuiteId: "S162",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S162-kpi-design.md",
        commit: "624f206b7495be52a2ce14a089a82251621bbbc2",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(KpiDesignCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(KpiDesignCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "kpi-design", version: "1.0.1", capability_id: "WX-WORK-S162", metadata: { work } };
    const instructions = [
      "# S162 synthetic KPI sum decomposition candidate",
      "Validate input against the declared schema, then call design(request) from scripts/design.cjs.",
      "Produce a structural sum check and definition requests. All nodes must have the same unit and observation grain.",
      "Neither targets nor observed values are accepted. The candidate does not establish that groups are disjoint or complete.",
      "A downstream S158 recomputation needs separately authorized exact definition references and frozen original observations. Review-existing, other relations and formal qualification remain pending.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "kpi-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
