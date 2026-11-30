import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ProfileCustomizationCandidateInput, ProfileCustomizationCandidateOutput } from "@repo/contracts/profile-customization-candidate";
import { runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const spec: WorkContentPackSpec = {
  root: fileURLToPath(new URL("../../../skills/work-profile-customization-candidate", import.meta.url)),
  packId: "work-profile-customization",
  packVersion: "0.1.0",
  expectedStableIds: ["S002"],
  pendingReviewIds: ["S002"],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S002",
      evalSuiteId: "S002",
      domain: "Shared / Universal",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S002-profile-customization.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }, {
        repo: "anthropics/knowledge-work-plugins",
        path: "small-business/skills/smb-onboard/SKILL.md",
        commit: "da38ec1ee89d41e5380e652a97382695003396e7",
        license: "Apache-2.0",
        strategy: "reference-only",
        copied: false,
      }, {
        repo: "alirezarezvani/claude-skills",
        path: "product-team/skills/ux-researcher-designer/SKILL.md",
        commit: "b0f2dfc1c27038155a910f7bc045d68b6e583a93",
        license: "MIT",
        strategy: "reference-only",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ProfileCustomizationCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ProfileCustomizationCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "profile-customization", version: "0.1.0", capability_id: "WX-WORK-S002", metadata: { work } };
    const instructions = [
      "# S002 synthetic presentation preference draft",
      "Validate bounded synthetic snapshots and call draftProfilePresentation(input) in scripts/summarize.cjs.",
      "Keep absent or unknown prior values separate from proposed changes and no-ops.",
      "Return a human-review difference report only. Never modify a profile, permission, identity or account.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "profile-customization/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
