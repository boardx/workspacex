import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SqlQueryPlanCandidateInput, SqlQueryPlanCandidateOutput } from "@repo/contracts/sql-query-plan-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-sql-query-plan-candidate", import.meta.url)),
  packId: "work-sql-query-plan",
  packVersion: "0.1.0",
  expectedStableIds: ["S160"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S160",
      evalSuiteId: "S160",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S160-sql-query.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "data/skills/write-query/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "github/awesome-copilot",
        path: "skills/postgresql-optimization/SKILL.md",
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SqlQueryPlanCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SqlQueryPlanCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sql-query", version: "1.0.1", capability_id: "WX-WORK-S160", metadata: { work } };
    const instructions = [
      "# S160 single-view query preparation",
      "Validate bounded synthetic fixture metadata and call planQuery(input) in scripts/plan.cjs.",
      "Return the read-only template and its parameters separately. Never substitute parameters into the SQL or execute it.",
      "The draft does not authorize a database, confirm schema provenance, or return query results.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sql-query/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
