import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { OfferDraftingCandidateInput, OfferDraftingCandidateOutput } from "@repo/contracts/offer-drafting-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-offer-drafting-candidate", import.meta.url)),
  packId: "work-offer-drafting",
  packVersion: "0.1.0",
  expectedStableIds: ["S132"],
  pendingReviewIds: ["S132"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S132",
      evalSuiteId: "S132",
      domain: "People & HR",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S132-offer-drafting.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "small-business/skills/job-post-builder/reference/offer-letter-template.md",
        commit: "5e504ae11498f2b8daa30d86b7dab97b2ecd8092",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "tuanductran/hr-skills",
        path: "skills/hr-offer-management/SKILL.md",
        commit: "8b379bdc8c1c896651b9bf2e67b69a14f307fb65",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(OfferDraftingCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(OfferDraftingCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "offer-drafting", version: "0.1.0", capability_id: "WX-WORK-S132", metadata: { work } };
    const instructions = [
      "# S132 synthetic blank offer template review",
      "Validate synthetic fixtures and call reviewTemplateSlots(input) in scripts/review.cjs.",
      "Check version and declared blank slots by section.",
      "Keep slots blank. Do not generate offers or offer terms, assess people, or send communications.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "offer-drafting/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
