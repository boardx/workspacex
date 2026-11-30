import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { WorkItemProposalsCandidateInput, WorkItemProposalsCandidateOutput } from "../src/work-item-proposals-candidate";

const require = createRequire(import.meta.url);
const { propose } = require("../../../skills/work-item-proposals-candidate/work-item-management/scripts/propose.cjs") as {
  propose: (input: unknown) => unknown;
};
const source = { kind: "s017-task", id: "meeting-action-1" };
const candidate = { candidateId: "candidate-1", title: "Review the monthly report", ownerHint: { principalId: "alice", side: "us" }, sourceRefs: [source] };
const task = { taskId: "existing-1", projectId: "project-1", title: "Review the monthly report", status: "todo", ownerUserId: "alice", originRefs: [] };
const fixture = { syntheticOnly: true, projectId: "project-1", reviewContextId: "w002-review-1",
  locale: "en-US", declaredMemberIds: ["alice", "bob"], candidates: [candidate], existingItems: [task] };
const run = (changes = {}) => WorkItemProposalsCandidateOutput.parse(propose(WorkItemProposalsCandidateInput.parse({ ...fixture, ...changes })));

it("preserves exact origin identity and keeps output proposals read-only", () => {
  const result = run({ existingItems: [{ ...task, title: "Different title", originRefs: [source.id] }] });
  expect(result).toMatchObject({ effectState: "proposed-not-applied", humanReviewRequired: true });
  expect(result.proposals).toMatchObject([{ kind: "noop-duplicate", taskId: task.taskId, candidateId: candidate.candidateId, sourceRefs: [source] }]);
});

it("uses normalized Jaccard similarity for same owner, with stable IDs on retry", () => {
  const changes = { candidates: [{ ...candidate, title: "  Ｒｅｖｉｅｗ the monthly status report " }] };
  const result = run(changes);
  expect(result.proposals).toMatchObject([{ kind: "merge-suggestion", matchBasis: "title-similarity", similarity: 0.8, taskId: task.taskId }]);
  expect(run(changes)).toEqual(result);
  expect(run({ ...changes, reviewContextId: "review-2" }).changeSetId).not.toBe(result.changeSetId);
});

it("only flags a similar different-owner item and ignores completed duplicates", () => {
  const result = run({ existingItems: [
    { ...task, ownerUserId: "bob" },
    { ...task, taskId: "already-done", status: "done", originRefs: [source.id] },
  ] });
  expect(result.proposals).toMatchObject([{ kind: "draft-create", ownerUserId: "alice", possibleDuplicateOf: [task.taskId],
    targetStatus: "todo", sourceRefs: [source] }]);
});

it.each([
  [null, "missing"],
  [{ principalId: "agent:helper" }, "agent-as-owner"],
  [{ principalId: "alice", side: "them" }, "external-party"],
  [{ principalId: "not-in-the-roster" }, "not-in-org"],
])("does not turn unresolved owner %j into a draft create", (ownerHint, reason) => {
  const result = run({ candidates: [{ ...candidate, ownerHint }], existingItems: [] });
  expect(result.proposals).toEqual([]);
  expect(result.needsOwner).toEqual([{ candidateId: candidate.candidateId, reason }]);
});

it("routes whitespace-only titles to needsTitle, and rejects cross-project snapshots and duplicates", () => {
  expect(run({ candidates: [{ ...candidate, title: "  " }] }).needsTitle).toEqual([candidate.candidateId]);
  expect(() => run({ existingItems: [{ ...task, projectId: "other" }] })).toThrow("INPUT_INVALID");
  expect(() => run({ candidates: [candidate, candidate] })).toThrow("INPUT_INVALID");
  expect(() => run({ candidates: [{ ...candidate, approvedBy: "reviewer" }] })).toThrow();
  expect(WorkItemProposalsCandidateOutput.safeParse({ ...run(), effectState: "applied" }).success).toBe(false);
});
