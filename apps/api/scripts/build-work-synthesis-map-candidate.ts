import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SynthesisMapCandidateInput, SynthesisMapCandidateOutput } from "@repo/contracts/synthesis-map-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-synthesis-map-candidate", import.meta.url)),
  packId: "work-synthesis-map",
  packVersion: "0.1.0",
  expectedStableIds: ["S169"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S169",
      evalSuiteId: "S169",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S169-knowledge-synthesis.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "enterprise-search/skills/knowledge-synthesis/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "github/awesome-copilot",
        path: "skills/build-evidence-map/SKILL.md",
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SynthesisMapCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SynthesisMapCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "knowledge-synthesis-review", version: "1.0.1", capability_id: "WX-WORK-S169", metadata: { work } };
    const instructions = [
      "# S169 synthetic proposition mapping",
      "Validate the bounded synthetic fixture and call buildSynthesisMap(input) in scripts/map.cjs.",
      "Preserve verbatim provenance and separate disagreements from dated changes. Report missing evidence without endorsing claims.",
      "This draft does not modify organizational knowledge or analyze clinical data.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "knowledge-synthesis-review/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
