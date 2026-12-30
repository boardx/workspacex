import { research as C } from "@repo/contracts";
import { GuidedEvidenceLedger, GUIDED_EVIDENCE_MATCH_LIMIT } from "./guided-evidence-ledger-record";
import { creditFailureForViewer } from "../agent-run/run-credit-failure";
import { z } from "zod";

export const GUIDED_REPORT_EVIDENCE_CACHE_LIMIT = 512;

/** Internal persisted JSON. Never use this schema for a response. */
export const PersistedResearchRuntimeSchema = C.GuidedResearchRuntime.extend({
  privateLedger: GuidedEvidenceLedger.optional(),
  privateReportEvidenceBatches: z.array(z.object({
    basis: z.string().regex(/^[a-f0-9]{64}$/), evidenceIds: z.array(z.string().min(1)).max(GUIDED_EVIDENCE_MATCH_LIMIT),
  }).strict()).max(GUIDED_REPORT_EVIDENCE_CACHE_LIMIT).optional(),
  // One digest per actual rejected request, like the durable model-call history.
  // Active warnings may be reconciled; these tombstones must never be evicted.
  privateSourceScreenRejectedRequests: z.array(C.GuidedResearchProviderBatchRejection.shape.requestBasis).optional(),
}).strict();

/** A completed or expired command owns no live workers. A supplement can
 * still be running after its primary succeeded, so close attempts separately. */
export function markInterruptedSearch(state: z.infer<typeof PersistedResearchRuntimeSchema>) {
  const interrupted = { status: "failed" as const, errorCode: "RESEARCH_EXECUTION_INTERRUPTED" };
  state.tasks = state.tasks.map(task => {
    if (task.status !== "running" && !task.searchAttempts?.some(attempt => attempt.status === "running")) return task;
    return {
      ...task,
      ...(task.status === "running" ? interrupted : {}),
      ...(task.searchAttempts && { searchAttempts: task.searchAttempts.map(attempt =>
        attempt.status === "running" ? { ...attempt, ...interrupted } : attempt) }),
    };
  });
  const counts = state.progress?.sourceCounts;
  if (state.progress && counts) {
    state.progress = { ...state.progress, sourceCounts: { ...counts, reading: 0, screening: 0 } };
  }
}

/** Positive selection from the authoritative public contract also excludes future private fields. */
export function toPublicResearchRuntime(state: unknown, viewerUserId?: string) {
  const input = state as Record<string, unknown>;
  const result = C.GuidedResearchRuntime.parse(Object.fromEntries(C.GuidedResearchRuntime.keyof().options.map(key => [key, input[key]])));
  if (result.creditFailure) {
    const filtered = creditFailureForViewer({ status: result.busy ? "running" : "failed", error: result.errorCode, creditFailure: result.creditFailure }, viewerUserId ?? "");
    result.creditFailure = filtered.creditFailure ?? null;
  }
  return result;
}
