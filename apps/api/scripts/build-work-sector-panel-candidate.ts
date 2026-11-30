import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SectorPanelInput, SectorPanelOutput } from "@repo/contracts/sector-panel-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-sector-panel-candidate"),
  packId: "work-sector-panel",
  packVersion: "0.1.0",
  expectedStableIds: ["S097"],
  pendingReviewIds: ["S097"],
};

export const buildSectorPanelCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S097",
      evalSuiteId: "S097",
      domain: "Finance & Investing",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S097-sector-overview.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SectorPanelInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SectorPanelOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "sector-overview", version: "0.1.0", capability_id: "WX-WORK-S097", metadata: { work } };
    const instructions = [
      "# S097 offline synthetic sector panel summary",
      "Call summarize(input) in scripts/summarize.cjs to compute a weighted synthetic panel result.",
      "Report omitted segments and the observed same-period denominator.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "sector-overview/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
