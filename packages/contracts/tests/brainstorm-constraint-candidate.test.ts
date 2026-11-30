import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { BrainstormConstraintCandidateInput, BrainstormConstraintCandidateOutput } from "../src/brainstorm-constraint-candidate";

const { screen } = createRequire(import.meta.url)("../../../skills/work-brainstorm-constraint-candidate/product-brainstorming/scripts/screen.cjs") as {
  screen: (input: unknown) => unknown;
};
const hard = { constraintId: "no-location", kind: "hard", description: "Do not collect worker location" };
const soft = { constraintId: "no-new-device", kind: "soft", description: "Prefer no new device" };
const location = { ideaId: "auto-check-in", text: "Check in automatically based on location", conflictIds: [hard.constraintId, soft.constraintId] };
const device = { ideaId: "local-terminal", text: "Use a shared sign-in terminal", conflictIds: [soft.constraintId] };
const checklist = { ideaId: "checklist", text: "Use a short handoff checklist", conflictIds: [] };
const fixture = { syntheticOnly: true, mode: "diverge-only", constraints: [hard, soft], ideas: [location, device, checklist] };
const run = (changes = {}) => BrainstormConstraintCandidateOutput.parse(screen(BrainstormConstraintCandidateInput.parse({ ...fixture, ...changes })));

it("parks hard conflicts and retains soft-only ideas for later checks", () => {
  expect(run()).toEqual({ mode: "diverge-only",
    pool: [
      { ideaId: device.ideaId, text: device.text, grounding: "speculative" },
      { ideaId: checklist.ideaId, text: checklist.text, grounding: "speculative" },
    ],
    parked: [{ ideaId: location.ideaId, reason: "hard-constraint", hardConstraintIds: [hard.constraintId] }],
    deferredSoftChecks: [{ ideaId: device.ideaId, constraintIds: [soft.constraintId] }], shortlist: [],
  });
});

it("keeps the shortlist empty even when all ideas clear hard screening", () => {
  expect(run({ ideas: [checklist] })).toMatchObject({ pool: [{ ideaId: checklist.ideaId }], parked: [], shortlist: [] });
});

it("fails closed on unknown constraints and duplicate ideas or conflict references", () => {
  expect(() => run({ constraints: [soft] })).toThrow("CONSTRAINT_UNRESOLVED");
  expect(() => run({ ideas: [location, location] })).toThrow("INPUT_INVALID");
  expect(() => run({ ideas: [{ ...device, conflictIds: [soft.constraintId, soft.constraintId] }] })).toThrow("INPUT_INVALID");
});

it("rejects unverifiable evidence, ranking and a claimed shortlist", () => {
  expect(() => run({ ideas: [{ ...checklist, findingIds: ["not-verified"] }] })).toThrow();
  expect(() => run({ ideas: [{ ...checklist, rank: 1 }] })).toThrow();
  expect(BrainstormConstraintCandidateOutput.safeParse({ ...run(), shortlist: [{ ideaId: checklist.ideaId }] }).success).toBe(false);
});
