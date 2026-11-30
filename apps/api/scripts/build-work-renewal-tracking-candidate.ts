import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { RenewalTrackingCandidateInput, RenewalTrackingCandidateOutput } from "@repo/contracts/renewal-tracking-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-renewal-tracking-candidate"),
  packId: "work-renewal-tracking",
  packVersion: "0.1.0",
  expectedStableIds: ["S116"],
  pendingReviewIds: ["S116"],
};

export const buildRenewalTrackingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S116",
      evalSuiteId: "S116",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S116-renewal-tracking.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(RenewalTrackingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(RenewalTrackingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "renewal-tracking", version: "0.1.0", capability_id: "WX-WORK-S116", metadata: { work } };
    const instructions = [
      "# S116 synthetic renewal notice tracking",
      "Call track(input) in scripts/track.cjs with fixed synthetic agreement terms and notice records.",
      "Use the supplied as-of date and subtract explicit calendar days. Keep missing or future notice evidence unresolved.",
      "Return a private review draft. Do not send notices, renew an agreement or schedule reminders.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "renewal-tracking/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
