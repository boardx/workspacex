import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ChannelEconomicsInput, ChannelEconomicsOutput } from "@repo/contracts/channel-economics-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-channel-economics-candidate"),
  packId: "work-channel-economics",
  packVersion: "0.1.0",
  expectedStableIds: ["S039"],
  pendingReviewIds: ["S039"],
};

export const buildChannelEconomicsCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S039",
      evalSuiteId: "S039",
      domain: "Marketing & Growth",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S039-marketing-plan.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ChannelEconomicsInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ChannelEconomicsOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "marketing-plan", version: "0.1.0", capability_id: "WX-WORK-S039", metadata: { work } };
    const instructions = [
      "# S039 offline marketing channel economics",
      "Call evaluate(input) in scripts/evaluate.cjs to compare proposed channel spend and conversion assumptions.",
      "Keep missing assumptions and a documented forecast of zero separately identifiable. The output is only a review draft.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "marketing-plan/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
