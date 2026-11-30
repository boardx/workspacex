import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { DataContextCandidateInput, DataContextCandidateOutput, DataContextMachineCandidateOutput } from "@repo/contracts/data-context-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-data-context-candidate", import.meta.url)),
  packId: "work-data-context",
  packVersion: "0.1.0",
  expectedStableIds: ["S165"],
  pendingReviewIds: ["S165"],
};

const machineSpec: WorkContentPackSpec = {
  ...spec,
  root: fileURLToPath(new URL("../../../skills/work-data-context-schema-candidate", import.meta.url)),
  packVersion: "0.2.0",
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const machineCompatible = process.argv.includes("--machine-compatible");
  const selectedPack = machineCompatible ? machineSpec : spec;
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S165",
      evalSuiteId: "S165",
      domain: "Data & Research",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S165-data-context-extraction.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "data/skills/explore-data/SKILL.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "wshobson/agents",
        path: "plugins/data-engineering/skills/data-quality-frameworks/SKILL.md",
        commit: "c96b5f6552dba32e4492307493ee613581430715",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(DataContextCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(machineCompatible ? DataContextMachineCandidateOutput : DataContextCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "data-context-extraction", version: machineCompatible ? "0.2.0" : "0.1.0", capability_id: "WX-WORK-S165", metadata: { work } };
    const instructions = [
      "# S165 Data Context Extraction",
      "Use the bounded synthetic fixture and call extractDataContext(input) in scripts/extract.cjs.",
      "Keep evidence references on each declared alternative. Surface missing or conflicting metadata and require human review.",
      "This candidate does not read data rows, grant access, or activate monitoring.",
    ].join("\n\n");
    writeFileSync(resolve(selectedPack.root, "data-context-extraction/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(selectedPack);
  }
}
