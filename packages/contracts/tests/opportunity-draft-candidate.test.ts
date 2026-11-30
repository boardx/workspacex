import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { OpportunityDraftCandidateInput, OpportunityDraftCandidateOutput } from "../src/opportunity-draft-candidate";

const require = createRequire(import.meta.url);
const { draft } = require("../../../skills/work-opportunity-draft-candidate/opportunity-update/scripts/draft.cjs") as {
  draft: (input: unknown) => unknown;
};
const proposed = { proposalId: "proposal-1", field: "closeDate", to: "2026-12-15", proposedFrom: "2026-12-01",
  source: { origin: "call-summary", evidenceRefId: "call:segment-3" } };
const fixture = { syntheticOnly: true, opportunityRef: "opportunity-fixture", baselineSource: "caller-supplied",
  baseline: { closeDate: "2026-12-01", nextStep: null }, proposals: [proposed] };
const run = (changes = {}) => OpportunityDraftCandidateOutput.parse(draft(OpportunityDraftCandidateInput.parse({ ...fixture, ...changes })));

it("keeps the exact draft and evidence but never yields writable CRM changes", () => {
  expect(run()).toMatchObject({ writableCount: 0, effectState: "proposed-not-applied",
    fields: [{ field: "closeDate", status: "field-not-writable", proposals: [proposed],
      approval: { requires: "per-field", unattendedAllowed: false } }] });
});

it("holds both conflicting proposals and rejects stale baselines before conflict classification", () => {
  const conflicting = { ...proposed, proposalId: "proposal-2", to: "2026-12-16",
    source: { origin: "user-instruction", evidenceRefId: "request-1" } };
  expect(run({ proposals: [proposed, conflicting] }).fields).toMatchObject([
    { status: "conflict", proposals: [proposed, conflicting] },
  ]);
  expect(run({ proposals: [proposed, { ...conflicting, proposedFrom: "2026-11-01" }] }).fields)
    .toMatchObject([{ status: "stale-proposal" }]);
});

it("reports invalid calendar values and same-value proposals without granting write authority", () => {
  expect(run({ proposals: [{ ...proposed, to: "2026-11-31" }] }).fields).toMatchObject([{ status: "invalid-value" }]);
  expect(run({ proposals: [{ ...proposed, to: "2026-12-01" }] }).fields).toMatchObject([{ status: "no-op" }]);
});

it("rejects duplicate ids and caller attempts to claim authority", () => {
  expect(() => run({ proposals: [proposed, proposed] })).toThrow("INPUT_INVALID");
  expect(() => run({ baselineSource: "crm-read" })).toThrow();
  expect(() => run({ proposals: [{ ...proposed, approved: true }] })).toThrow();
  expect(OpportunityDraftCandidateOutput.safeParse({ ...run(), writableCount: 1 }).success).toBe(false);
});
