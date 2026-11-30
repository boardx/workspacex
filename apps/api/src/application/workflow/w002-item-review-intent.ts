import { z } from "zod";
import {
  TaskGatesDraftReadInput,
  TaskGatesDraftReadOutput,
} from "@repo/contracts/task-gates-source-candidate";
import { fingerprint } from "./instance-commands";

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
