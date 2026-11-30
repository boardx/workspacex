import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MatterManagementCandidateInput, MatterManagementCandidateOutput } from "@repo/contracts/matter-management-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-matter-management-candidate/matter-management/scripts/review.cjs";
const { reviewTimeline } = require(script) as { reviewTimeline: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const event = (sequence: number, from: string, to: string, occurredOn = "2026-11-29") =>
  ({ sequence, from, to, occurredOn, source: source(`event-${sequence}`), anchor: `R${sequence}` });
const a = event(1, "intake", "review", "2026-11-25");
const b = event(2, "review", "awaiting-decision");
const c = event(3, "awaiting-decision", "closed", "2026-11-30");
const history = { source: source("history"), matterId: "m1", reportedStage: "closed", events: [c, a, b] };
const checklist = { source: source("checklist"), jurisdiction: "US", initialStage: "intake", allowedTransitions: [
  { from: "intake", to: "review" }, { from: "review", to: "awaiting-decision" }, { from: "awaiting-decision", to: "closed" },
] };
const fixture = { syntheticOnly: true, intent: "review-supplied-matter-timeline", scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" }, history, checklist };
const run = (changes = {}) => MatterManagementCandidateOutput.parse(reviewTimeline(MatterManagementCandidateInput.parse({ ...fixture, ...changes })));

it("uses the actual exact candidate package script", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-matter-management/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/review.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("orders explicit evidence and reproduces a stage while keeping pending human review", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review",
    evidence: { history: history.source, checklist: checklist.source },
    timeline: [a, b, c].map(event => ({ event, status: "consistent" })),
    stageCheck: { reportedStage: "closed", evidencedThroughStage: "closed", reproducedStage: "closed", status: "matches" },
    humanDecisionRequired: true,
  });
  expect(run({ history: { ...history, reportedStage: "review" } }).stageCheck.status).toBe("disagrees");
  expect(run({ history: { ...history, reportedStage: null } }).stageCheck.status).toBe("missing-report");
});

it("does not infer a missing event or apply subsequent stages after an unresolved gap", () => {
  const d = event(4, "closed", "review", "2026-12-01");
  expect(run({ history: { ...history, events: [a, c, d] } })).toMatchObject({
    timeline: [{ status: "consistent" }, { status: "sequence-gap" }, { status: "unverified-after-gap" }],
    stageCheck: { evidencedThroughStage: "review", reproducedStage: null, status: "incomplete-history" },
    recommendedActions: ["reconcile-event-history"],
  });
  expect(run({ history: { ...history, events: [] } }).stageCheck).toMatchObject({ status: "incomplete-history", evidencedThroughStage: null, reproducedStage: null });
});

it("distinguishes regression in dates, previous-stage mismatch and unlisted transitions", () => {
  const cases = [
    [event(2, "review", "awaiting-decision", "2026-11-01"), "date-regression"],
    [event(2, "intake", "review"), "stage-discontinuity"],
    [event(2, "review", "closed"), "transition-not-listed"],
  ] as const;
  for (const [bad, status] of cases) expect(run({ history: { ...history, events: [a, bad] } }).timeline[1]?.status).toBe(status);
});

it("blocks a mismatched overlay and rejects duplicate sequence or wrong matter identity", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", timeline: [], stageCheck: { reportedStage: null, reproducedStage: null, status: "blocked-overlay" },
  });
  expect(() => run({ history: { ...history, events: [a, a] } })).toThrow("S113_DUPLICATE_EVENT_SEQUENCE");
  expect(() => run({ history: { ...history, matterId: "other" } })).toThrow("S113_MATTER_MISMATCH");
});
