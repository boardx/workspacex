import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ArchitectureDesignInput, ArchitectureDesignOutput } from "@repo/contracts/architecture-design-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-architecture-design-candidate"),
  packId: "work-architecture-design",
  packVersion: "0.1.0",
  expectedStableIds: ["S173"],
  pendingReviewIds: ["S173"],
};

export const buildArchitectureDesignCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S173",
      evalSuiteId: "S173",
      domain: "Engineering & IT",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S173-architecture-design.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ArchitectureDesignInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ArchitectureDesignOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "architecture-design", version: "0.1.0", capability_id: "WX-WORK-S173", metadata: { work } };
    const instructions = [
      "# S173 software dependency architecture draft",
      "Call design(input) in scripts/design.cjs with a bounded synthetic software component dependency graph.",
      "Retain component evidence, derive prerequisite layers, and flag missing endpoints or cyclic dependencies for review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "architecture-design/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
