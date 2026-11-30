import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { OpportunityMapCandidateInput, OpportunityMapCandidateOutput } from "../src/opportunity-map-candidate";

const require = createRequire(import.meta.url);
const { mapSeeds } = require("../../../skills/work-opportunity-map-candidate/opportunity-mapping/scripts/map.cjs") as {
  mapSeeds: (input: unknown) => unknown;
};
const outcome = { actor: "new team members", behavior: "find the approver", direction: "increase" };
const need = { kind: "need", id: "handoff", text: "New employees do not know who can approve access" };
const solution = { kind: "solution", id: "search-box", text: "Add organization search", addressesNeedId: need.id };
const fixture = { syntheticOnly: true, outcome, seeds: [solution, need] };
const run = (changes = {}) => OpportunityMapCandidateOutput.parse(mapSeeds(OpportunityMapCandidateInput.parse({ ...fixture, ...changes })));

it("preserves a structured outcome, separates explicit solutions, and leaves all choices unresolved", () => {
  expect(run()).toEqual({
    mode: "assumption-seed-review", root: { status: "anchored", source: "caller-outcome", outcome },
    opportunities: [{ id: need.id, text: need.text, origin: "assumption" }],
    solutions: [{ id: solution.id, text: solution.text, addressesNeedId: need.id, origin: "reclassified-from-opportunity" }],
    decision: { status: "insufficient-evidence", proposedTarget: null }, handoff: {},
  });
});

it("returns an unanchored preview when no complete outcome has been supplied", () => {
  expect(run({ outcome: null })).toMatchObject({ root: { status: "unanchored" },
    decision: { status: "insufficient-evidence", proposedTarget: null }, handoff: {} });
});

it("rejects seeds with no need, dangling solution edges, and duplicate IDs", () => {
  expect(() => run({ seeds: [solution] })).toThrow("EVIDENCE_EMPTY");
  expect(() => run({ seeds: [need, { ...solution, addressesNeedId: "nonexistent" }] })).toThrow("INPUT_INVALID");
  expect(() => run({ seeds: [need, { ...solution, id: need.id }] })).toThrow("INPUT_INVALID");
});

it("cannot accept caller evidence, priority, or a human decision", () => {
  expect(() => run({ seeds: [{ ...need, findingId: "unverified" }] })).toThrow();
  expect(() => run({ acceptedBy: "caller" })).toThrow();
  expect(OpportunityMapCandidateOutput.safeParse({ ...run(), handoff: { S067: "start" } }).success).toBe(false);
});
