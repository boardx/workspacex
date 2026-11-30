import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { LegalChronologyCandidateInput, LegalChronologyCandidateOutput } from "@repo/contracts/legal-chronology-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-legal-chronology-candidate"),
  packId: "work-legal-chronology",
  packVersion: "0.1.0",
  expectedStableIds: ["S119"],
  pendingReviewIds: ["S119"],
};

export const buildLegalChronologyCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S119",
      evalSuiteId: "S119",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S119-legal-chronology.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(LegalChronologyCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(LegalChronologyCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "legal-chronology", version: "0.1.0", capability_id: "WX-WORK-S119", metadata: { work } };
    const instructions = [
      "# S119 synthetic legal chronology evidence",
      "Call organize(input) in scripts/organize.cjs with an explicit synthetic event index and source statements.",
      "Group dated events without inferring within-day order. Keep missing, incomplete and competing dates unresolved.",
      "Preserve anchors and wait for human review. Do not announce legal conclusions or trigger workflow actions.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "legal-chronology/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
