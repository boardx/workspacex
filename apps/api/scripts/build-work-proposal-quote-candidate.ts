import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ProposalQuoteCandidateInput, ProposalQuoteCandidateOutput } from "@repo/contracts/proposal-quote-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-proposal-quote-candidate"),
  packId: "work-proposal-quote",
  packVersion: "0.1.0",
  expectedStableIds: ["S036"],
  passSections: ["## 第一阶段", "## 第二阶段"],
};

export const buildProposalQuoteCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S036",
      evalSuiteId: "S036",
      domain: "Sales",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S036-proposal-builder.md",
        commit: "ddddbec4292648eb90b1cd23d514e73290a29b05",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US", "zh-CN"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ProposalQuoteCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ProposalQuoteCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "proposal-builder", version: "1.0.1", capability_id: "WX-WORK-S036", metadata: { work } };
    const instructions = [
      "# S036 synthetic internal quote review",
      "Call draftQuote(input) in scripts/quote.cjs with a bounded synthetic catalog and approval policy.",
      "Use exact minor units and supplied thresholds. Refuse unknown SKUs, incompatible basis, or missing policy.",
      "The draft stays internal for human review. No customer proposal, actual funds, CRM or send action.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "proposal-builder/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
