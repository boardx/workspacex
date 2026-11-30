import { expect, it } from "vitest";
import { matchW006ProjectCaptureApproval, w006ProjectCaptureReviewPreview } from "../../src/application/work-content/w006-project-capture-approval";

const context = {
  instanceId: "instance", stageId: "capture_review", attempt: 1,
  lease: { orgId: "org" } as Parameters<typeof w006ProjectCaptureReviewPreview>[0]["lease"],
};
const finding = {
  projectId: "project", threadId: "thread", findingId: "finding", findingDigest: "a".repeat(64),
  sources: [{ artifactId: "source", versionId: "v1", sha256: "b".repeat(64) }],
};
const approval = {
  gateId: "capture_review-gate-1", decidedBy: "reviewer",
  effectPreview: w006ProjectCaptureReviewPreview(context, finding),
};

it("maps an exact runtime approval to the deliberate reviewer and gate", () => {
  expect(matchW006ProjectCaptureApproval({ ...context, approval }, finding)).toEqual({
    approvalRequestId: approval.gateId, reviewerUserId: approval.decidedBy,
  });
  expect(approval.effectPreview.payloadPreview).toEqual({ findingId: "finding", proposalDigest: expect.stringMatching(/^[a-f0-9]{64}$/) });
});

it("refuses missing approval, another stage, another attempt, and an absent human identity", () => {
  expect(matchW006ProjectCaptureApproval({ ...context, approval: null }, finding)).toBeNull();
  expect(matchW006ProjectCaptureApproval({ ...context, stageId: "stage", approval }, finding)).toBeNull();
  expect(matchW006ProjectCaptureApproval({ ...context, attempt: 2, approval }, finding)).toBeNull();
  expect(matchW006ProjectCaptureApproval({ ...context, approval: { ...approval, decidedBy: "" } }, finding)).toBeNull();
});

it("refuses changed finding bytes, evidence versions, thread, or workflow instance", () => {
  for (const changed of [{ ...finding, findingDigest: "c".repeat(64) }, { ...finding, threadId: "different-thread" },
    { ...finding, sources: [{ ...finding.sources[0]!, versionId: "v2" }] }]) {
    expect(matchW006ProjectCaptureApproval({ ...context, approval }, changed)).toBeNull();
  }
  expect(matchW006ProjectCaptureApproval({ ...context, instanceId: "other", approval }, finding)).toBeNull();
});

it("never treats a generic approval or an altered preview as project capture approval", () => {
  expect(matchW006ProjectCaptureApproval({ ...context, approval: { gateId: approval.gateId, decidedBy: approval.decidedBy } }, finding)).toBeNull();
  expect(matchW006ProjectCaptureApproval({ ...context, approval: {
    ...approval, effectPreview: { ...approval.effectPreview, capabilityCategory: "artifact.write" },
  } }, finding)).toBeNull();
});
