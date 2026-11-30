import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { NdaReviewCandidateInput, NdaReviewCandidateOutput } from "@repo/contracts/nda-review-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-nda-review-candidate/nda-review/scripts/triage.cjs";
const { triage } = require(script) as { triage: (input: unknown) => unknown };
const a = { receivingPartyId: "alpha", term: { kind: "fixed-days", days: 365 }, anchor: { blockId: "C1", quote: "Alpha: 365 days." } };
const b = { receivingPartyId: "beta", term: { kind: "fixed-days", days: 366 }, anchor: { blockId: "C2", quote: "Beta: 366 days." } };
const nda = { source: { versionId: "nda-1", sha256: "a".repeat(64) }, partyIds: ["alpha", "beta"], obligations: [a, b] };
const checklist = { source: { versionId: "checklist-1", sha256: "b".repeat(64) }, jurisdiction: "US", requireBothDirections: true, maxFixedDays: 365 };
const fixture = { syntheticOnly: true, intent: "triage-nda-obligations", scope: { projectId: "synthetic-p", jurisdiction: "US" }, nda, checklist };
const run = (changes = {}) => NdaReviewCandidateOutput.parse(triage(NdaReviewCandidateInput.parse({ ...fixture, ...changes })));

it("pins the exact code in the packaged candidate", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-nda-review/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/triage.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("shows two evidenced directions and records exact duration threshold findings", () => {
  expect(run()).toMatchObject({
    summary: "pending-review",
    obligationMatrix: [
      { receivingPartyId: "alpha", status: "within-limit", term: a.term, anchors: [a.anchor] },
      { receivingPartyId: "beta", status: "over-limit", term: b.term, anchors: [b.anchor] },
    ],
    validation: { directionality: "both-directions-evidenced", requiredDirectionsEvidenced: true },
    riskFlags: ["duration-check"],
    evidence: { nda: nda.source, checklist: checklist.source },
    humanDecisionRequired: true,
  });
});

it("distinguishes a missing direction from an evidenced but unstated term", () => {
  const unstated = { ...a, term: { kind: "unstated" } };
  expect(run({ nda: { ...nda, obligations: [unstated] } })).toMatchObject({
    validation: { directionality: "one-direction-evidenced", requiredDirectionsEvidenced: false },
    obligationMatrix: [{ status: "unstated", term: unstated.term, anchors: [a.anchor] }, { status: "missing", term: null, anchors: [] }],
    unknowns: ["alpha", "beta"], recommendedActions: ["confirm-direction", "confirm-terms"],
  });
});

it("keeps contradictory durations unresolved and flags indefinite periods separately", () => {
  const other = { ...a, term: { kind: "fixed-days", days: 180 }, anchor: { ...a.anchor, blockId: "C3" } };
  expect(run({ nda: { ...nda, obligations: [a, other, { ...b, term: { kind: "indefinite" } }] } })).toMatchObject({
    obligationMatrix: [{ status: "conflicting", term: null, anchors: [a.anchor, other.anchor] }, { status: "indefinite" }],
    unknowns: ["alpha"], riskFlags: ["terms-unresolved", "duration-check"],
  });
});

it("suppresses quotations for a mismatched overlay and rejects inconsistent party identity", () => {
  const held = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(held).toMatchObject({ summary: "blocked-overlay", riskFlags: ["overlay-mismatch"], recommendedActions: ["select-matching-checklist"] });
  expect(held.obligationMatrix.every(item => item.status === "overlay-mismatch" && item.anchors.length === 0)).toBe(true);
  expect(() => run({ nda: { ...nda, partyIds: ["alpha", "alpha"] } })).toThrow("S104_DUPLICATE_PARTY");
  expect(() => run({ nda: { ...nda, obligations: [{ ...a, receivingPartyId: "stranger" }] } })).toThrow("S104_UNKNOWN_RECEIVING_PARTY");
  expect(() => run({ nda: { ...nda, obligations: [a, a] } })).toThrow("S104_DUPLICATE_ANCHOR");
});
