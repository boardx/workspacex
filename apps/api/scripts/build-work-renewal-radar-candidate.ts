import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RenewalRadarCandidateInput, RenewalRadarCandidateOutput } from "@repo/contracts/renewal-radar-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-renewal-radar-candidate"),
  packId: "work-renewal-radar",
  packVersion: "1.1.0",
  expectedStableIds: ["S033"],
};

export const buildRenewalRadarCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S033",
      evalSuiteId: "S033",
      domain: "Sales & Revenue",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S033-renewal-radar.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RenewalRadarCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RenewalRadarCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "renewal-radar", version: "1.1.0", capability_id: "WX-WORK-S033", metadata: { work } };
    const instructions = [
      "# S033 synthetic renewal decision calendar",
      "Call review(input) in scripts/review.cjs with synthetic contracts and an exact internal lead-day policy.",
      "Calculate action dates from supplied notice terms and order by the resulting dates. Keep missing terms and signals explicit.",
      "Return a pending renewal calendar. No external action or definitive commercial decision.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "renewal-radar/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
