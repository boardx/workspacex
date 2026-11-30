import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { MetricDefinitionCandidateInput, MetricDefinitionCandidateOutput } from "@repo/contracts/metric-definition-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-metric-definition-source-candidate", import.meta.url)),
  packId: "work-metric-definition",
  packVersion: "0.2.0",
  expectedStableIds: ["S166"],
  pendingReviewIds: ["S166"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S166",
      evalSuiteId: "S166",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S166-metric-definition.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "data/skills/build-dashboard/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "wshobson/agents",
        path: "plugins/business-analytics/skills/kpi-dashboard-design/SKILL.md",
        commit: "c96b5f6552dba32e4492307493ee613581430715",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(MetricDefinitionCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(MetricDefinitionCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "metric-definition", version: "0.2.0", capability_id: "WX-WORK-S166", metadata: { work } };
    const instructions = [
      "# S166 Metric Definition",
      "The worker supplies the verified current project field catalog to scripts/define.cjs.",
      "Report explicit gaps and the fixed null and zero-denominator policy. The result is a draft for human review.",
      "Do not compute observations, activate monitoring, or write an authoritative metric definition.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "metric-definition/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
