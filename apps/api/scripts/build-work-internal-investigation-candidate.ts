import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { InternalInvestigationCandidateInput, InternalInvestigationCandidateOutput } from "@repo/contracts/internal-investigation-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-internal-investigation-candidate"),
  packId: "work-internal-investigation",
  packVersion: "0.1.0",
  expectedStableIds: ["S118"],
  pendingReviewIds: ["S118"],
};

export const buildInternalInvestigationCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S118",
      evalSuiteId: "S118",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S118-internal-investigation.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(InternalInvestigationCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(InternalInvestigationCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "internal-investigation", version: "0.1.0", capability_id: "WX-WORK-S118", metadata: { work } };
    const instructions = [
      "# S118 synthetic investigation evidence coverage",
      "Call organize(input) in scripts/organize.cjs with the bounded synthetic issue plan and individually anchored observations.",
      "Keep documented custody distinct from unresolved custody. Preserve competing evidence and avoid counting repeated origins twice within a relation.",
      "Return evidence coverage for human review. Do not infer culpability, contact anyone, or act on a finding.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "internal-investigation/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
