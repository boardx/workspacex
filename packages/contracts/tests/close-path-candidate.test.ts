import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ClosePathCandidateInput, ClosePathCandidateOutput } from "../src/close-path-candidate";

const { schedule } = createRequire(import.meta.url)("../../../skills/work-close-path-candidate/close-plan/scripts/schedule.cjs") as {
  schedule: (input: unknown) => unknown;
};
const seller = { rowId: "seller-review", responsibility: "us", status: "open", dependsOn: [], durationDays: 2, completionEvidenceId: null };
const buyer = { rowId: "buyer-review", responsibility: "them", status: "open", dependsOn: [seller.rowId],
  durationDays: 2, completionEvidenceId: null };
const fixture = { syntheticOnly: true, asOf: "2026-11-27", targetSignDate: "2026-12-02",
  workingDates: ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"],
  steps: [buyer, seller], completionEvidenceIds: ["review-receipt"] };
const run = (changes = {}) => ClosePathCandidateOutput.parse(schedule(ClosePathCandidateInput.parse({ ...fixture, ...changes })));

it("forward schedules dependent buyer and seller steps, skipping undeclared working dates", () => {
  expect(run()).toMatchObject({ feasibility: "feasible", earliestSignDate: "2026-12-02", approvalGranted: false,
    crmChangeProposals: [], rows: [
      { rowId: buyer.rowId, responsibility: "them", earliestFinish: "2026-12-02" },
      { rowId: seller.rowId, responsibility: "us", earliestFinish: "2026-11-30" },
    ] });
  expect(run({ targetSignDate: "2026-12-01" })).toMatchObject({ feasibility: "infeasible", earliestSignDate: "2026-12-02" });
});

it("does not treat a reported completion without evidence as done", () => {
  const reported = { ...seller, status: "reported-done" };
  expect(run({ steps: [buyer, reported] })).toMatchObject({ earliestSignDate: "2026-12-02",
    rows: [expect.any(Object), { status: "done-unverified" }] });
  expect(run({ steps: [buyer, { ...reported, completionEvidenceId: "review-receipt" }] }))
    .toMatchObject({ earliestSignDate: "2026-11-30", rows: [expect.any(Object), { status: "done" }] });
  expect(() => run({ steps: [buyer, { ...reported, completionEvidenceId: "made-up" }] })).toThrow("INPUT_INVALID");
});

it("keeps missing duration or calendar extent indeterminate", () => {
  expect(run({ steps: [buyer, { ...seller, durationDays: null }] })).toMatchObject({ feasibility: "indeterminate",
    earliestSignDate: null, rows: [{ unresolved: "upstream-unresolved" }, { unresolved: "missing-duration" }] });
  expect(run({ workingDates: fixture.workingDates.slice(0, 3) })).toMatchObject({ feasibility: "indeterminate",
    earliestSignDate: null, rows: [{ unresolved: "calendar-exhausted" }, { unresolved: null }] });
});

it("rejects cycles and misordered calendars", () => {
  expect(() => run({ steps: [buyer, { ...seller, dependsOn: [buyer.rowId] }] })).toThrow("CLOSE_PLAN_DEPENDENCY_CYCLE");
  expect(() => run({ workingDates: [...fixture.workingDates].reverse() })).toThrow("INPUT_INVALID");
  expect(() => run({ workingDates: ["2025-02-29"] })).toThrow();
});
