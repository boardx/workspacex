import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OkrAlignmentCandidateInput, OkrAlignmentCandidateOutput } from "@repo/contracts/okr-alignment-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-okr-alignment-candidate"),
  packId: "work-okr-alignment",
  packVersion: "0.1.0",
  expectedStableIds: ["S198"],
  pendingReviewIds: ["S198"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildOkrAlignmentCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S198",
      evalSuiteId: "S198",
      domain: "Executive",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S198-okr-alignment.md",
        commit: "f8ced9185840656a825185d21b778c2d77b95da9",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OkrAlignmentCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OkrAlignmentCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "okr-alignment", version: "1.0.1", capability_id: "WX-WORK-S198", metadata: { work } };
    const instructions = [
      "# S198 bounded cycle setup check",
      "Call check(input) in scripts/check.cjs with an exact synthetic structured company, division and team OKR worksheet.",
      "Check explicit hierarchical edges, missing measurable fields, orphan targets and output-type share.",
      "Read-only structure check. Do not change objectives, assess individual performance or infer alignment.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "okr-alignment/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
