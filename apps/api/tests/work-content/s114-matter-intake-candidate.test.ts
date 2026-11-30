import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MatterIntakeCandidateInput, MatterIntakeCandidateOutput } from "@repo/contracts/matter-intake-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-matter-intake-candidate/matter-intake/scripts/intake.cjs";
const { prepareIntake } = require(script) as { prepareIntake: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const draft = { type: "contract-draft", source: source("contract-v2"), anchor: "start" };
const counterparty = { type: "counterparty-record", source: source("business-v1"), anchor: "party" };
const request = { lane: "contract-review", requestSource: source("request-v4"), requestedReviewBy: "2026-11-30", materials: [draft, counterparty] };
const checklist = { source: source("checklist-v1"), jurisdiction: "US", lanes: [
  { lane: "contract-review", requiredSlots: ["contract-draft", "counterparty-record"], requireRequestedReviewDate: true },
  { lane: "nda-review", requiredSlots: ["contract-draft"], requireRequestedReviewDate: false },
] };
const fixture = { syntheticOnly: true, intent: "prepare-matter-intake", scope: { projectId: "synthetic-p", intakeKey: "intake-01", jurisdiction: "US", asOf: "2026-11-30" }, request, checklist };
const run = (changes = {}) => MatterIntakeCandidateOutput.parse(prepareIntake(MatterIntakeCandidateInput.parse({ ...fixture, ...changes })));

it("matches the immutable install pack for pending-review candidate import", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-matter-intake/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/intake.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("proposes a known review lane and preserves exact source versions and slots", () => {
  expect(run()).toMatchObject({
    summary: "ready-for-human-triage",
    recommendedLane: "contract-review",
    requestedTiming: { state: "on-as-of", requestedReviewBy: "2026-11-30", requestSource: request.requestSource },
    evidence: { request: request.requestSource, checklist: checklist.source, slots: [
      { type: "contract-draft", state: "present", materials: [draft] },
      { type: "counterparty-record", state: "present", materials: [counterparty] },
    ] },
    validation: { overlayMatches: true, laneSupported: true, materialsComplete: true },
    humanDecisionRequired: true,
  });
});

it("preserves a missing required slot and declines to invent an unsupported review lane", () => {
  expect(run({ request: { ...request, materials: [draft] } })).toMatchObject({
    summary: "needs-information", unknowns: ["required-material"],
    evidence: { slots: [expect.objectContaining({ state: "present" }), { type: "counterparty-record", state: "missing", materials: [] }] },
  });
  expect(run({ request: { ...request, lane: "general-matter" } })).toMatchObject({
    summary: "needs-information", recommendedLane: null, unknowns: ["lane"], evidence: { slots: [] },
  });
});

it("uses the checklist to distinguish a missing required date, optional date and a past request", () => {
  expect(run({ request: { ...request, requestedReviewBy: null } })).toMatchObject({
    summary: "needs-information", requestedTiming: { state: "unspecified", requestedReviewBy: null },
    unknowns: ["requested-review-date"],
  });
  expect(run({ request: { ...request, lane: "nda-review", requestedReviewBy: null } })).toMatchObject({
    summary: "ready-for-human-triage", unknowns: ["requested-review-date"],
  });
  expect(run({ request: { ...request, requestedReviewBy: "2026-11-29" } })).toMatchObject({
    summary: "ready-for-human-triage", requestedTiming: { state: "earlier-than-as-of" },
    recommendedActions: ["review-past-requested-date"], riskFlags: ["requested-date-past"],
    assumptions: ["requested-date-is-not-a-legal-deadline"],
  });
});

it("blocks the wrong jurisdiction and rejects conflicting checklist rows or invalid dates", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", recommendedLane: null, evidence: { slots: [] },
    requestedTiming: { state: "blocked-overlay", requestedReviewBy: null },
  });
  expect(() => run({ checklist: { ...checklist, lanes: [checklist.lanes[0]!, checklist.lanes[0]!] } }))
    .toThrow("S114_AMBIGUOUS_INTAKE_CHECKLIST");
  expect(MatterIntakeCandidateInput.safeParse({ ...fixture, request: { ...request, requestedReviewBy: "2026-02-30" } }).success).toBe(false);
});
