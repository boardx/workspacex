import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BoundJournalEntryInput, BoundJournalEntryOutput } from "@repo/contracts/journal-entry-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-journal-entry-source-candidate"),
  packId: "work-journal-entry",
  packVersion: "0.2.0",
  expectedStableIds: ["S082"],
  pendingReviewIds: ["S082"],
};

export const buildBoundJournalEntryCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S082",
      evalSuiteId: "S082",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S082-journal-entry.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BoundJournalEntryInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BoundJournalEntryOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "journal-entry", version: "0.2.0", capability_id: "WX-WORK-S082", metadata: { work } };
    const instructions = [
      "# S082 non-posting journal draft",
      "The worker supplies an exact authorized current project upload to scripts/draft.cjs.",
      "Retain line evidence, separate known subtotals and unresolved fields, and report the exact debit-credit difference when it can be computed.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "journal-entry/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
