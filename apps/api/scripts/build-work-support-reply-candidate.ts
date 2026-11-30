import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { SupportReplyCandidateInput, SupportReplyCandidateOutput } from "@repo/contracts/support-reply-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-support-reply-candidate"),
  packId: "work-support-reply",
  packVersion: "0.1.0",
  expectedStableIds: ["S188"],
  pendingReviewIds: ["S188"],
};

export const buildSupportReplyCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S188",
      evalSuiteId: "S188",
      domain: "Customer Success",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S188-draft-support-response.md",
        commit: "cc982b5d4edec83a0e8209a6eda9fd1a874eff5c",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SupportReplyCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SupportReplyCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "draft-support-response", version: "1.0.1", capability_id: "WX-WORK-S188", metadata: { work } };
    const instructions = [
      "# S188 synthetic support-reply candidate",
      "Call draft(request) from scripts/draft.cjs with server-verified synthetic issue labels.",
      "No source facts, dates, links or commitments are inferred. Preserve unfilled slots and keep human review required.",
      "The output is a trial draft. Never send or write a ticket.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "draft-support-response/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
