import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SystemDesignInput, SystemDesignOutput } from "@repo/contracts/system-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-system-design-candidate"),
  packId: "work-system-design",
  packVersion: "0.1.0",
  expectedStableIds: ["S174"],
  pendingReviewIds: ["S174"],
};

export const buildSystemDesignCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S174",
      evalSuiteId: "S174",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S174-system-design.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SystemDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SystemDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "system-design", version: "0.1.0", capability_id: "WX-WORK-S174", metadata: { work } };
    const instructions = [
      "# S174 software system documentation draft",
      "Call document(input) in scripts/document.cjs with bounded synthetic requirements and interface references.",
      "Preserve requirement-to-interface traceability and report missing contract, evidence or effect for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "system-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
