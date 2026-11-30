import { TaskGatesDraftReadOutput } from "@repo/contracts/task-gates-source-candidate";
import { describe, expect, it } from "vitest";
import { w002ItemReviewIntent } from "../../src/application/workflow/w002-item-review-intent";

const hash = "a".repeat(64);
const scope = { orgId: "org-1", instanceId: "workflow-1", attempt: 1, projectId: "project-1" };
const item = {
  candidateId: "C3", evidenceId: "L3", deliverable: "Prepare staging", dueAsStated: null,
  decisionGate: "awaiting-decision", requiresConfirmation: true, precondition: null, reviveWhen: null,
  evidence: { kind: "notes-line", id: "L3", quote: "COMMIT D3 | Prepare staging." },
};

function currentDraft() {
  const current = TaskGatesDraftReadOutput.parse({
    status: "read", receipt: { trialRunId: "task-run", versionId: "s017", expectedSha256: hash },
    draft: {
      scope: "decision-gates-only", status: "pending-human-review",
      source: { projectId: scope.projectId, artifactId: "file", versionId: "file-v1", sha256: hash },
      meetingReceipt: { trialRunId: "summary-run", versionId: "s006", expectedSha256: hash },
      candidates: [item],
      excluded: [{ candidateId: "C2", evidenceId: "L2", reason: "decision-superseded", supersededBy: "D3",
        evidence: { kind: "notes-line", id: "L2", quote: "COMMIT D2 | Old scope." } }],
    },
  });
  if (current.status !== "read") throw new Error("Expected authorized fixture");
  return current;
}

describe("W002 item review intent", () => {
  it("binds one exact selection and leaves the selected commitment pending", () => {
    const preview = w002ItemReviewIntent(scope, currentDraft());
    expect(preview.selectable).toEqual([{ candidateId: "C3", evidenceId: "L3" }]);
    expect(preview.excluded).toEqual([{ candidateId: "C2", reason: "decision-superseded" }]);
    expect(preview.select({ reviewVersion: preview.reviewVersion, candidateId: "C3", evidenceId: "L3" })).toEqual({
      status: "pending-human-review", reviewVersion: preview.reviewVersion,
      candidateId: "C3", evidenceId: "L3", decisionGate: "awaiting-decision",
    });
  });

  it("rejects bulk and generic approval, excluded candidates and wrong anchors", () => {
    const preview = w002ItemReviewIntent(scope, currentDraft());
    const selection = { reviewVersion: preview.reviewVersion, candidateId: "C3", evidenceId: "L3" };
    for (const input of [
      [selection], { ...selection, decision: "approved" }, { ...selection, candidateIds: ["C3"] },
      { ...selection, candidateId: "C2", evidenceId: "L2" }, { ...selection, evidenceId: "L9" },
    ]) {
      expect(() => preview.select(input)).toThrow("W002_ITEM_REVIEW_UNAVAILABLE");
    }
  });

  it("invalidates a selection after a new attempt, another instance or an updated exact receipt", () => {
    const current = currentDraft();
    const { reviewVersion } = w002ItemReviewIntent(scope, current);
    const selection = { reviewVersion, candidateId: "C3", evidenceId: "L3" };
    const revised = currentDraft();
    revised.receipt.expectedSha256 = "b".repeat(64);
    const sourceRevision = currentDraft();
    sourceRevision.draft.source.versionId = "file-v2";
    const changed = [
      w002ItemReviewIntent({ ...scope, attempt: 2 }, current),
      w002ItemReviewIntent({ ...scope, instanceId: "workflow-2" }, current),
      w002ItemReviewIntent({ ...scope, orgId: "org-2" }, current),
      w002ItemReviewIntent(scope, revised),
      w002ItemReviewIntent(scope, sourceRevision),
    ];
    for (const preview of changed) {
      expect(preview.reviewVersion).not.toBe(reviewVersion);
      expect(() => preview.select(selection)).toThrow("W002_ITEM_REVIEW_UNAVAILABLE");
    }
  });

  it("rejects inconsistent persisted data and a source outside this project", () => {
    const dup = currentDraft();
    dup.draft.candidates.push(dup.draft.candidates[0]!);
    const conflicting = currentDraft();
    conflicting.draft.excluded[0]!.candidateId = "C3";
    const wrongEvidence = currentDraft();
    wrongEvidence.draft.candidates[0]!.evidenceId = "another-quote";
    for (const draft of [dup, conflicting, wrongEvidence]) {
      expect(() => w002ItemReviewIntent(scope, draft)).toThrow("W002_ITEM_REVIEW_UNAVAILABLE");
    }
    expect(() => w002ItemReviewIntent({ ...scope, projectId: "other-project" }, currentDraft()))
      .toThrow("W002_ITEM_REVIEW_UNAVAILABLE");
  });
});
