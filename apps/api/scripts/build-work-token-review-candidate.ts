import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { TokenReviewInput, TokenReviewOutput } from "@repo/contracts/token-review-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-token-review-candidate"),
  packId: "work-token-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S077"],
  pendingReviewIds: ["S077"],
};

export const buildTokenReviewCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S077",
      evalSuiteId: "S077",
      domain: "Product & Design",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S077-design-system.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(TokenReviewInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(TokenReviewOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "design-system", version: "0.1.0", capability_id: "WX-WORK-S077", metadata: { work } };
    const instructions = [
      "# S077 offline token graph review",
      "Call inspect(input) in scripts/inspect.cjs to resolve declarations in synthetic design token graphs.",
      "Report unresolved references, cycles, type mismatches and missing evidence for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "design-system/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
