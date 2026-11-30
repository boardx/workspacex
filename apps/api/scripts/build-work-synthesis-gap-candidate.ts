import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SynthesisGapInput, SynthesisGapOutput } from "@repo/contracts/synthesis-gap-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-synthesis-gap-candidate"),
  packId: "work-research-synthesis",
  packVersion: "0.1.0",
  expectedStableIds: ["S063"],
  passSections: ["## 第一阶段"],
};

export const buildSynthesisGapCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S063",
      evalSuiteId: "S063",
      domain: "Data & Research",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S063-research-synthesis.md",
        commit: "cc982b5d4edec83a0e8209a6eda9fd1a874eff5c",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SynthesisGapInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SynthesisGapOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "research-synthesis", version: "1.0.1", capability_id: "WX-WORK-S063", metadata: { work } };
    const instructions = [
      "# S063 synthetic evidence-gap candidate",
      "Given server-verified saved S171 trial evidence, execute gaps(request) from scripts/gaps.cjs.",
      "The input contains only claim IDs with insufficient evidence and wording omit. Emit gaps without findings.",
      "Do not treat this subset as qualified S063, independent appraisal or authorization.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "research-synthesis/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
