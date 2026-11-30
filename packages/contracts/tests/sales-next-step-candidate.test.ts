import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { SalesNextStepCandidateInput, SalesNextStepCandidateOutput } from "../src/sales-next-step-candidate";
const require = createRequire(import.meta.url);
const { adjudicate } = require("../../../skills/work-sales-next-step-candidate/sales-call-summary/scripts/next-step.cjs") as {
  adjudicate: (input: unknown) => unknown;
};
const date = "2026-12-10";
const us = { segmentId: "L7", side: "us", text: "I will join the review on 2026-12-10." };
const them = { segmentId: "L8", side: "them", text: "I confirm 2026-12-10 for the review." };
const ourNote = { segmentId: us.segmentId, quote: us.text, posture: "stated-commitment", dateAsStated: date };
const theirNote = { segmentId: them.segmentId, quote: them.text, posture: "explicit-acceptance", dateAsStated: date };
const fixture = { syntheticOnly: true, callStatus: "ended", nextStepId: "review", segments: [us, them], annotations: [ourNote, theirNote] };
const run = (changes = {}) => SalesNextStepCandidateOutput.parse(adjudicate(SalesNextStepCandidateInput.parse({ ...fixture, ...changes })));

it("requires matching literal dates from both sides and preserves quote references", () => {
  expect(run()).toMatchObject({ status: "mutual-dated", dateAsStated: date, dateIssue: "none",
    annotationAuthority: "fixture-declared", crmChangeProposals: [],
    evidence: [{ segmentId: "L7", quote: us.text, side: "us" }, { segmentId: "L8", quote: them.text, side: "them" }] });
});

it("does not infer commitment from tentative or unknown speaker text", () => {
  expect(run({ annotations: [ourNote, { ...theirNote, posture: "tentative" }] })).toMatchObject({ status: "one-sided", dateAsStated: null });
  expect(run({ segments: [us, { ...them, side: "unknown" }], annotations: [theirNote] }))
    .toMatchObject({ status: "none", evidence: [] });
});

it("keeps mutually annotated but inconsistent dates unresolved", () => {
  const text = "I confirm 2026-12-11 for the review.";
  expect(run({ segments: [us, { ...them, text }],
    annotations: [ourNote, { ...theirNote, quote: text, dateAsStated: "2026-12-11" }] }))
    .toMatchObject({ status: "mutual-undated", dateIssue: "conflicting-dates", dateAsStated: null });
  expect(run({ annotations: [ourNote, { ...theirNote, dateAsStated: undefined }] }))
    .toMatchObject({ status: "mutual-undated", dateIssue: "missing-shared-date" });
});

it("fails closed on invented quotes, mismatched literal dates and ongoing calls", () => {
  expect(() => run({ annotations: [{ ...ourNote, quote: "I confirm a different review" }] })).toThrow("S028_EVIDENCE_UNRESOLVED");
  expect(() => run({ annotations: [{ ...ourNote, dateAsStated: "2026-12-11" }] })).toThrow("S028_EVIDENCE_UNRESOLVED");
  expect(() => run({ callStatus: "ongoing" })).toThrow();
  expect(() => run({ sendFollowUp: true })).toThrow();
});
