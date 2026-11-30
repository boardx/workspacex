import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { AuditJournalControlInput, AuditJournalControlOutput } from "@repo/contracts/audit-journal-control-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-audit-journal-control-candidate"),
  packId: "work-audit-evidence",
  packVersion: "0.5.0",
  expectedStableIds: ["S086"],
  pendingReviewIds: ["S086"],
};

export const buildSourceAuditJournalControlCandidate = () => buildWorkContentPack(spec);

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
      inputSchema: zodToJsonSchema(AuditJournalControlInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(AuditJournalControlOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "audit-support", version: "0.6.0", capability_id: "WX-WORK-S086", metadata: { work } };
    const instructions = [
      "# Journal authorization controls on raw synthetic evidence",
      "Use only raw current posting and approval registers resolved by the server with authorization and fixed digests.",
      "Join on exact journal IDs, distinguish incomplete and conflicting approvals, and report separation and timing exceptions only where evidenced. Never infer professional approval or control effectiveness. This synthetic read-only candidate does not grant source access.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "audit-support/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
