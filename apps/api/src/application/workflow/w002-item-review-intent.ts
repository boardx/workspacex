import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  TaskGatesDraftReadInput,
  TaskGatesDraftReadOutput,
} from "@repo/contracts/task-gates-source-candidate";
import { fingerprint } from "./instance-commands";
import { gateIdOf, type GateEffectPreview } from "./human-gate-state";
import type { StageExecution } from "./run-instance";

type CurrentDraft = Extract<z.infer<typeof TaskGatesDraftReadOutput>, { status: "read" }>;
type ReviewScope = { orgId: string; instanceId: string; attempt: number; projectId: string };

const ItemReviewInput = z.object({
  reviewVersion: TaskGatesDraftReadInput.shape.expectedSha256,
  candidateId: z.string().min(1).max(80),
  evidenceId: z.string().min(1).max(80),
}).strict();

export class W002ItemReviewUnavailable extends Error {
  constructor() {
    super("W002_ITEM_REVIEW_UNAVAILABLE");
  }
}

/** The caller supplies a current, actor-authorized draft and scope from the server.
 * This prepares one review intent. It neither accepts review decisions nor authorizes effects.
 */
export function w002ItemReviewIntent(scope: ReviewScope, current: CurrentDraft) {
  if (!scope.orgId || !scope.instanceId || !Number.isSafeInteger(scope.attempt) || scope.attempt < 1 ||
      current.draft.source.projectId !== scope.projectId) {
    throw new W002ItemReviewUnavailable();
  }
  const { source, meetingReceipt, candidates, excluded } = current.draft;
  const entries = new Map(candidates.map(candidate => [candidate.candidateId, candidate]));
  const excludedIds = new Set(excluded.map(item => item.candidateId));
  if (entries.size !== candidates.length || excludedIds.size !== excluded.length ||
      candidates.some(item => excludedIds.has(item.candidateId) || item.evidence.id !== item.evidenceId)) {
    throw new W002ItemReviewUnavailable();
  }

  const reviewVersion = fingerprint({ scope, source, meetingReceipt, receipt: current.receipt });
  return {
    reviewVersion,
    selectable: candidates.map(item => ({ candidateId: item.candidateId, evidenceId: item.evidence.id })),
    excluded: excluded.map(item => ({ candidateId: item.candidateId, reason: item.reason })),
    select(input: unknown) {
      const request = ItemReviewInput.safeParse(input);
      if (!request.success || request.data.reviewVersion !== reviewVersion) throw new W002ItemReviewUnavailable();
      const candidate = entries.get(request.data.candidateId);
      if (!candidate || candidate.evidence.id !== request.data.evidenceId) throw new W002ItemReviewUnavailable();
      return {
        status: "pending-human-review" as const,
        reviewVersion,
        candidateId: candidate.candidateId,
        evidenceId: candidate.evidence.id,
        decisionGate: candidate.decisionGate,
      };
    },
  };
}

type ReviewStage = Pick<StageExecution, "instanceId" | "stageId" | "attempt" | "lease">;

/** Binds the plan stage's human review to one current item and its exact evidence.
 * The preview itself grants no membership, condition resolution or board access.
 */
export function w002ItemReviewGatePreview(
  stage: ReviewStage, projectId: string, current: CurrentDraft, selection: unknown,
): GateEffectPreview {
  if (stage.stageId !== "plan" || stage.lease.instanceId !== stage.instanceId) throw new W002ItemReviewUnavailable();
  const scope = { orgId: stage.lease.orgId, instanceId: stage.instanceId, attempt: stage.attempt, projectId };
  const selected = w002ItemReviewIntent(scope, current).select(selection);
  const item = current.draft.candidates.find(candidate => candidate.candidateId === selected.candidateId);
  if (!item) throw new W002ItemReviewUnavailable();
  return {
    capabilityCategory: "board.read",
    targetSystem: "board",
    summary: "Review one meeting commitment before planning a board proposal.",
    payloadPreview: {
      reviewVersion: selected.reviewVersion, candidateId: selected.candidateId, evidenceId: selected.evidenceId,
      inputDigest: fingerprint(item),
    },
  };
}

/** Matches a human review from trusted native execution, without granting S142 eligibility. */
export function matchW002ItemReviewGate(
  stage: ReviewStage & Pick<StageExecution, "approval">, projectId: string, current: CurrentDraft, selection: unknown,
) {
  const { approval } = stage;
  if (!approval?.decidedBy.trim() || approval.gateId !== gateIdOf(stage.stageId, stage.attempt)) return null;
  try {
    const expected = w002ItemReviewGatePreview(stage, projectId, current, selection);
    if (!isDeepStrictEqual(approval.effectPreview, expected)) return null;
    return { gateId: approval.gateId, decidedBy: approval.decidedBy };
  } catch (error) {
    if (error instanceof W002ItemReviewUnavailable) return null;
    throw error;
  }
}
