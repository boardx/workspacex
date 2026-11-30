import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { PortfolioCheckInput, PortfolioCheckOutput } from "@repo/contracts/portfolio-check-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-portfolio-check-candidate"),
  packId: "work-portfolio-check",
  packVersion: "0.1.0",
  expectedStableIds: ["S099"],
  pendingReviewIds: ["S099"],
};

export const buildPortfolioCheckCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S099",
      evalSuiteId: "S099",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S099-portfolio-monitoring.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(PortfolioCheckInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(PortfolioCheckOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "portfolio-monitoring", version: "0.1.0", capability_id: "WX-WORK-S099", metadata: { work } };
    const instructions = [
      "# S099 offline portfolio concentration comparison",
      "Call check(input) in scripts/check.cjs to compare synthetic group shares with supplied ceilings.",
      "Preserve incomplete and zero denominators for human review.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "portfolio-monitoring/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
