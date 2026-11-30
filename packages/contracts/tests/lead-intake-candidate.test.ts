import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { LeadIntakeCandidateInput, LeadIntakeCandidateOutput } from "../src/lead-intake-candidate";

const script = new URL("../../../skills/work-lead-intake-candidate/lead-triage/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-lead-intake/0.1.0.json", import.meta.url);
type Input = z.input<typeof LeadIntakeCandidateInput>;
const { triageOrganizationLead } = createRequire(import.meta.url)(script.pathname) as { triageOrganizationLead: (input: Input) => unknown };
const evidence = { organizationId: "fixture-org", recordId: "fixture-doc" };
const medium = { state: "observed", strength: "medium", evidence } as const;
const blank = { state: "blank" } as const;
const notQueried = { state: "not-queried" } as const;
function fixture(): Input {
  return { syntheticOnly: true, organizationId: evidence.organizationId, accountMatch: "unique",
    fit: { state: "observed", tier: "A", evidence },
    signals: { sourceQuality: medium, messageSpecificity: blank, priorEngagement: notQueried, timingTrigger: notQueried } };
}
function run(input: Input) {
  return LeadIntakeCandidateOutput.parse(triageOrganizationLead(LeadIntakeCandidateInput.parse(input)));
}
it("packs the exact version and composes synthetic fit and intent without routing", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({ priority: "P1", route: "unassigned", humanReviewRequired: true,
    signals: { messageSpecificity: { state: "blank" }, priorEngagement: { state: "not-queried" } },
    intent: { boostApplied: false, level: "medium" } });
});
it("applies one boost even when two signals qualify, and does not infer absent fit", () => {
  const input = fixture();
  input.signals = { ...input.signals, sourceQuality: blank, priorEngagement: medium, timingTrigger: medium };
  expect(run(input).intent).toMatchObject({ base: "low", boostApplied: true, level: "medium" });
  expect(run({ ...input, fit: notQueried }).priority).toBe("P2");
});
it("holds ambiguity and rejects other-organization evidence", () => {
  const input = fixture();
  expect(run({ ...input, accountMatch: "ambiguous" })).toMatchObject({ priority: "hold", reason: "account-ambiguous" });
  expect(() => run({ ...input, fit: { state: "observed", tier: "A", evidence: { ...evidence, organizationId: "other" } } }))
    .toThrow("S025_EVIDENCE_SCOPE_MISMATCH");
});
