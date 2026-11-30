import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AuditExceptionIndexInput, AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-audit-exception-index-candidate"),
  packId: "work-audit-evidence",
  packVersion: "0.4.0",
  expectedStableIds: ["S086"],
  pendingReviewIds: ["S086"],
};

export const buildSourceAuditExceptionIndexCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(AuditExceptionIndexInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AuditExceptionIndexOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "audit-support", version: "0.5.0", capability_id: "WX-WORK-S086", metadata: { work } };
    const instructions = [
      "# W038 audit exception index for scoped evidence",
      "Use the worker-verified receipts and call prepare(input) in scripts/prepare.cjs.",
      "Build a traceable review index for differences, unknowns, failed criteria and uncovered finance controls; keep finance blocked. Keep only coordinates, not underlying evidence text. Call only on verified upstream input; this script cannot authorize sources. Do not approve or produce an audit opinion.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "audit-support/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
