import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { ProfileReadinessInput, ProfileReadinessOutput } from "@repo/contracts/profile-readiness-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-profile-readiness-candidate"),
  packId: "work-profile-readiness",
  packVersion: "0.1.0",
  expectedStableIds: ["S001"],
  pendingReviewIds: ["S001"],
};

export const buildProfileReadinessCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S001",
      evalSuiteId: "S001",
      domain: "Shared / Universal",
      riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v1/skills/S001-profile-onboarding.md",
        commit: "f10f2299e990ac9c4464a8534542cb67a8873a51",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(ProfileReadinessInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(ProfileReadinessOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "profile-onboarding", version: "0.1.0", capability_id: "WX-WORK-S001", metadata: { work } };
    const instructions = [
      "# S001 offline profile readiness",
      "Call prepare(input) in scripts/prepare.cjs to reconcile synthetic onboarding preferences.",
      "Distinguish declared selections, template suggestions and unresolved alternatives.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "profile-onboarding/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
