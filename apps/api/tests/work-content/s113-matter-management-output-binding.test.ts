import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MatterManagementCandidateInput, MatterManagementCandidateOutput } from "@repo/contracts/matter-management-candidate";
import { matchesMatterManagementDraft } from "../../src/application/skill/prepare-matter-management-trial";

const require = createRequire(import.meta.url);
const { reviewTimeline } = require("../../../../skills/work-matter-management-candidate/matter-management/scripts/review.cjs") as { reviewTimeline: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const first = { sequence: 1, from: "intake", to: "review", occurredOn: "2026-11-24", source: source("event-1"), anchor: "R1" };
const last = { sequence: 3, from: "awaiting-decision", to: "closed", occurredOn: "2026-11-30", source: source("event-3"), anchor: "R3" };
const input = MatterManagementCandidateInput.parse({
  syntheticOnly: true, intent: "review-supplied-matter-timeline", scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" },
  history: { source: source("history"), matterId: "m1", reportedStage: "closed", events: [last, first] },
  checklist: { source: source("checklist"), jurisdiction: "US", initialStage: "intake", allowedTransitions: [
    { from: "intake", to: "review" }, { from: "review", to: "awaiting-decision" }, { from: "awaiting-decision", to: "closed" },
  ] },
});
const output = MatterManagementCandidateOutput.parse(reviewTimeline(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "matter-timeline-review.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts true anchored results but rejects promotion of an unverified timeline", () => {
  expect(matchesMatterManagementDraft(input, [artifact(output)])).toBe(true);
  expect(output.stageCheck).toMatchObject({ status: "incomplete-history", reproducedStage: null });
  const edited = structuredClone(output);
  edited.timeline[1]!.status = "consistent";
  edited.stageCheck = { status: "matches", reportedStage: "closed", reproducedStage: "closed", evidencedThroughStage: "closed" };
  edited.validation.completeHistory = true;
  edited.recommendedActions = [];
  expect(MatterManagementCandidateOutput.safeParse(edited).success).toBe(true);
  expect(matchesMatterManagementDraft(input, [artifact(edited)])).toBe(false);
});

it("rejects changed source/version and altered event anchors even when shape-valid", () => {
  expect(matchesMatterManagementDraft(input, [artifact({ ...output, evidence: { ...output.evidence, history: source("other") } })])).toBe(false);
  const changed = structuredClone(output);
  changed.timeline[0]!.event.anchor = "unverified-anchor";
  expect(matchesMatterManagementDraft(input, [artifact(changed)])).toBe(false);
});

it("requires the exact single named artifact and verifies its actual bytes", () => {
  const good = artifact(output);
  expect(matchesMatterManagementDraft(input, [{ ...good, name: "closed-matter.json" }])).toBe(false);
  expect(matchesMatterManagementDraft(input, [{ ...good, sizeBytes: 0 }])).toBe(false);
  expect(matchesMatterManagementDraft(input, [good, good])).toBe(false);
});

it("accepts the appropriate blocked overlay draft without disclosing timeline", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesMatterManagementDraft(mismatch, [artifact(reviewTimeline(mismatch))])).toBe(true);
  expect(matchesMatterManagementDraft(mismatch, [artifact(output)])).toBe(false);
});
