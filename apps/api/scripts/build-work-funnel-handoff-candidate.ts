import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { FunnelHandoffInput, FunnelHandoffOutput } from "@repo/contracts/funnel-handoff-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-funnel-handoff-candidate"),
  packId: "work-funnel-handoff",
  packVersion: "0.1.0",
  expectedStableIds: ["S038"],
  pendingReviewIds: ["S038"],
};

export const buildFunnelHandoffCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S038",
      evalSuiteId: "S038",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S038-revenue-operations.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(FunnelHandoffInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(FunnelHandoffOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "revenue-operations", version: "0.1.0", capability_id: "WX-WORK-S038", metadata: { work } };
    const instructions = [
      "# S038 offline funnel handoff reconciliation",
      "Call reconcile(input) in scripts/reconcile.cjs with same-window aggregate synthetic handoffs.",
      "Return signed receipt differences while preserving unknown evidence.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "revenue-operations/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
