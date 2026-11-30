import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { BrainstormConstraintCandidateInput, BrainstormConstraintCandidateOutput } from "@repo/contracts/brainstorm-constraint-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-brainstorm-constraint-candidate"),
  packId: "work-brainstorm-constraint",
  packVersion: "0.1.0",
  expectedStableIds: ["S066"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildBrainstormConstraintCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S066",
      evalSuiteId: "S066",
      domain: "Product",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S066-product-brainstorming.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(BrainstormConstraintCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(BrainstormConstraintCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "product-brainstorming", version: "1.0.1", capability_id: "WX-WORK-S066", metadata: { work } };
    const instructions = [
      "# S066 synthetic idea constraint screening",
      "Validate the structured synthetic fixture and call screen(input) in scripts/screen.cjs.",
      "Use explicit fixture-linked constraints. Park hard conflicts during divergence and defer soft checks without ranking or choosing any idea.",
      "This preview does not infer legal restrictions, verify independent evidence, generate new ideas, or produce a shortlist.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "product-brainstorming/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
