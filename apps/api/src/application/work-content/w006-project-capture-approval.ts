import { isDeepStrictEqual } from "node:util";
import { fingerprint } from "../workflow/instance-commands";
import { gateIdOf, type GateEffectPreview } from "../workflow/human-gate-state";
import type { StageExecution } from "../workflow/run-instance";

interface Finding {
  readonly projectId: string;
  readonly threadId: string;
  readonly findingId: string;
  readonly findingDigest: string;
  readonly sources: readonly { readonly artifactId: string; readonly versionId: string; readonly sha256: string }[];
}

type ReviewContext = Pick<StageExecution, "instanceId" | "stageId" | "attempt" | "lease">;

/** A single-finding preview for a future W006 project capture-review runtime stage. */
export function w006ProjectCaptureReviewPreview(context: ReviewContext, finding: Finding): GateEffectPreview {
  const { projectId, threadId, findingId, findingDigest, sources } = finding;
  const proposalDigest = fingerprint({
    orgId: context.lease.orgId, instanceId: context.instanceId, attempt: context.attempt,
    projectId, threadId, findingId, findingDigest, sources,
  });
  return {
    capabilityCategory: "knowledge.graph.write",
    targetSystem: "knowledge",
    summary: "Review one project knowledge candidate for proposed staging.",
    payloadPreview: { findingId, proposalDigest },
  };
}

/** Accepts only the approved preview furnished by the native runtime. This check makes no write and confers no authority. */
export function matchW006ProjectCaptureApproval(
  execution: ReviewContext & Pick<StageExecution, "approval">,
  finding: Finding,
): { readonly approvalRequestId: string; readonly reviewerUserId: string } | null {
  const { stageId, attempt, approval } = execution;
  if (stageId !== "capture_review" || !approval?.decidedBy ||
      approval.gateId !== gateIdOf(stageId, attempt) ||
      !isDeepStrictEqual(approval.effectPreview, w006ProjectCaptureReviewPreview(execution, finding))) return null;
  return { approvalRequestId: approval.gateId, reviewerUserId: approval.decidedBy };
}
