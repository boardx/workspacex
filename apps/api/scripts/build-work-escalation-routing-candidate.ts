import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { EscalationRoutingCandidateInput, EscalationRoutingCandidateOutput } from "@repo/contracts/escalation-routing-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-escalation-routing-candidate"),
  packId: "work-escalation-routing",
  packVersion: "0.1.0",
  expectedStableIds: ["S117"],
  pendingReviewIds: ["S117"],
};

export const buildEscalationRoutingCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S117",
      evalSuiteId: "S117",
      domain: "Legal & Compliance",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S117-escalation-routing.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(EscalationRoutingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(EscalationRoutingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "escalation-routing", version: "0.1.0", capability_id: "WX-WORK-S117", metadata: { work } };
    const instructions = [
      "# S117 synthetic escalation routing proposal",
      "Call proposeRoute(input) in scripts/route.cjs with an explicit synthetic classification and a fixed jurisdiction routing table.",
      "Propose only one exact enabled match. Missing classifications, disabled rules and multiple matches remain unresolved.",
      "Produce a review-only suggestion. Do not notify a queue, assign an owner, or execute an escalation.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "escalation-routing/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
