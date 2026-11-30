import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StudySynthesisInput, StudySynthesisOutput } from "@repo/contracts/study-synthesis-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-study-synthesis-candidate"),
  packId: "work-study-synthesis",
  packVersion: "0.1.0",
  expectedStableIds: ["S004"],
  pendingReviewIds: ["S004"],
};

export const buildStudySynthesisCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S004",
      evalSuiteId: "S004",
      domain: "Shared / Universal",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S004-research-synthesis.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StudySynthesisInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StudySynthesisOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "research-synthesis", version: "0.1.0", capability_id: "WX-WORK-S004", metadata: { work } };
    const instructions = [
      "# S004 offline study evidence synthesis",
      "Call synthesize(input) in scripts/synthesize.cjs to compare synthetic source families.",
      "Surface supporting, contradictory and inconclusive evidence for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "research-synthesis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
