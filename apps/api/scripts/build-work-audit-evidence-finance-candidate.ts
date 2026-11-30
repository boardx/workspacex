import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceOutput } from "@repo/contracts/audit-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-audit-evidence-finance-candidate"),
  packId: "work-audit-evidence",
  packVersion: "0.3.0",
  expectedStableIds: ["S086"],
  pendingReviewIds: ["S086"],
};

export const buildSourceAuditEvidenceWithFinanceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S086",
      evalSuiteId: "S086",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S086-audit-support.md",
        commit: "a64a8f9c3f3187e13397fdb6cddcbbf37bb4c646",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(AuditEvidenceWithFinanceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AuditEvidenceWithFinanceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "audit-support", version: "0.4.0", capability_id: "WX-WORK-S086", metadata: { work } };
    const instructions = [
      "# W038 partial audit evidence draft with finance reconciliation",
      "Use the worker-verified receipts and call prepare(input) in scripts/prepare.cjs.",
      "Keep the four scoped drafts separate and preserve the blocked finance gate and uncovered rule families. Do not approve or produce an audit opinion.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "audit-support/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
