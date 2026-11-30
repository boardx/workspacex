import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  SecurityReviewControlIds, SecurityReviewEvidenceInput, SecurityReviewEvidenceOutput,
} from "@repo/contracts/security-review-evidence-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-security-review-evidence-candidate"),
  packId: "work-security-review",
  packVersion: "0.1.0",
  expectedStableIds: ["S180"],
  pendingReviewIds: ["S180"],
};

export const buildSecurityReviewEvidenceCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S180", evalSuiteId: "S180", domain: "Engineering & IT", riskClass: "medium",
      dependencies: { required: [], optional: [] },
      provenance: [
        { repo: "boardx/workspacex", path: "requirements/work-stack-v1/skills/S180-security-review.md",
          commit: "f10f2299e990ac9c4464a8534542cb67a8873a51", license: "Apache-2.0", strategy: "original", copied: false },
        { repo: "wshobson/agents", path: "plugins/review-agent-governance/README.md",
          commit: "c96b5f6552dba32e4492307493ee613581430715", license: "MIT", strategy: "reference-only", copied: false },
        { repo: "anthropics/skills", path: "skills/skill-creator/SKILL.md",
          commit: "e4bb5d960d87126ff3b3a8af1a104b7db67560ba", license: "Apache-2.0", strategy: "reference-only", copied: false },
      ],
      locales: ["en-US"], jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(SecurityReviewEvidenceInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(SecurityReviewEvidenceOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "security-review", version: "0.1.0", capability_id: "WX-WORK-S180", metadata: { work } };
    const instructions = [
      "# S180 security review evidence checklist",
      "Run review(input) from scripts/review.cjs with synthetic attestations for one declared scope and revision.",
      "Compare each required category with evidence from the same scope and revision whose validity includes the review date.",
      "Separate missing, stale, conflicting, and unassessed evidence. Report evidence readiness for a human reviewer.",
      "This offline draft reads only the supplied attestation fields. A recorded attestation does not establish that the control is effective.",
    ].join("\n\n");
    const path = resolve(spec.root, "security-review");
    writeFileSync(resolve(path, "SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
    writeFileSync(resolve(path, "scripts/controls.json"), JSON.stringify(SecurityReviewControlIds) + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
