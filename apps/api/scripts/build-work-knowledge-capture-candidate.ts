import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { KnowledgeCaptureCandidateInput, KnowledgeCaptureCandidateOutput, KnowledgeCaptureMachineCandidateOutput } from "@repo/contracts/knowledge-capture-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-knowledge-capture-candidate"),
  packId: "work-knowledge-capture",
  packVersion: "0.1.0",
  expectedStableIds: ["S016"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

const machineSpec: WorkContentPackSpec = {
  ...spec,
  root: resolve(dirname(scriptPath), "../../../skills/work-knowledge-capture-schema-candidate"),
  packVersion: "0.2.0",
};

export const buildKnowledgeCaptureCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  const machineCompatible = process.argv.includes("--machine-compatible");
  const selectedPack = machineCompatible ? machineSpec : spec;
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S016",
      evalSuiteId: "S016",
      domain: "Shared",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S016-knowledge-capture.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["zh-CN", "en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(KnowledgeCaptureCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(machineCompatible ? KnowledgeCaptureMachineCandidateOutput : KnowledgeCaptureCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "knowledge-capture", version: machineCompatible ? "1.0.2" : "1.0.1", capability_id: "WX-WORK-S016", metadata: { work } };
    const instructions = [
      "# S016 labelled knowledge capture candidate",
      "Call capture(input) in scripts/capture.cjs for one synthetic general sweep source with explicit line labels.",
      "Preserve exact line anchors and source version. Recognize explicit labels only. Capture commitments and open questions without a write path.",
      "Refuse digest mismatches. This candidate does not read authorized source bytes, write to knowledge, or create tasks.",
    ].join("\n\n");
    writeFileSync(resolve(selectedPack.root, "knowledge-capture/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(selectedPack);
  }
}
