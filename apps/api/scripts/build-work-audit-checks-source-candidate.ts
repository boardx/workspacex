import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { zodToJsonSchema } from "zod-to-json-schema";
import { BoundModelAuditInput, BoundModelAuditOutput, BoundReconciliationInput, BoundReconciliationOutput } from "@repo/contracts/audit-checks-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-audit-checks-source-candidate"),
  packId: "work-audit-checks", packVersion: "0.2.0",
  expectedStableIds: ["S083", "S090"], pendingReviewIds: ["S083", "S090"],
};

const skills = [
  {
    id: "S083", name: "reconciliation", input: BoundReconciliationInput, output: BoundReconciliationOutput,
    text: "Match one same-currency ledger row and statement row per exact key. Keep missing and unknown amounts distinct.",
  },
  {
    id: "S090", name: "model-audit", input: BoundModelAuditInput, output: BoundModelAuditOutput,
    text: "Recompute one-level sums of referenced input cells, retaining unknown terms and source references. Refuse nested formulas.",
  },
] as const;

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    for (const skill of skills) {
      const work = {
        stableId: skill.id, evalSuiteId: skill.id, domain: "Finance & Investing", riskClass: "medium",
        dependencies: { required: [], optional: [] },
        provenance: [{
          repo: "boardx/workspacex", path: `requirements/work-stack-v1/skills/${skill.id}-${skill.name}.md`,
          commit: "f10f2299e990ac9c4464a8534542cb67a8873a51", license: "Apache-2.0", strategy: "original", copied: false,
        }],
        locales: ["en-US"], jurisdictions: ["CN", "US"],
        inputSchema: zodToJsonSchema(skill.input, { $refStrategy: "none" }),
        outputSchema: zodToJsonSchema(skill.output, { $refStrategy: "none" }),
      };
      const manifest = { name: skill.name, version: "0.2.0", capability_id: `WX-WORK-${skill.id}`, metadata: { work } };
      const instructions = [
        `# ${skill.id} ${skill.name} synthetic candidate`,
        "Use only the worker-bound exact project files and call check(input) in scripts/check.cjs.",
        skill.text,
        "Retain human review. Do not approve, publish, or write to sources.",
      ].join("\n\n");
      writeFileSync(resolve(spec.root, skill.name, "SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
    }
  } else {
    runWorkContentPackCli(spec);
  }
}
