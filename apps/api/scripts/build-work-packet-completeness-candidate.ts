import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PacketCompletenessInput, PacketCompletenessOutput } from "@repo/contracts/packet-completeness-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-packet-completeness-candidate"),
  packId: "work-packet-completeness",
  packVersion: "0.1.0",
  expectedStableIds: ["S101"],
  pendingReviewIds: ["S101"],
};

export const buildPacketCompletenessCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S101",
      evalSuiteId: "S101",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S101-transaction-materials.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PacketCompletenessInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PacketCompletenessOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "transaction-materials", version: "0.1.0", capability_id: "WX-WORK-S101", metadata: { work } };
    const instructions = [
      "# S101 offline transaction packet inventory",
      "Call check(input) in scripts/check.cjs to compare synthetic packet slots with declared material revisions.",
      "Preserve missing, stale, uncited and conflicting entries for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "transaction-materials/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
