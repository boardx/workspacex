/**
 * `decideApproval` (F112 · uc-8-2 · Approval gate step 2: one of three exits).
 *
 * ## Concurrency semantics -- which option this implementation chooses and why
 *
 * The `chat.ts` contract comment mentions two things: ① I-29 "of two concurrent approvals, only
 * one takes effect and the other receives status-changed"; ② "duplicate approve with the same
 * `(requestId, expectedStatus)` should return the same `taskId` without creating a second task"
 * (idempotent replay). Under the current contract input shape, these two **cannot both hold
 * precisely** -- the contract carries no idempotency key (nonce/idempotency-key) indicating "which
 * attempt of the same decision this is", so `(requestId, expectedStatus="paused")` alone cannot
 * distinguish "same caller retrying" from "another caller racing".
 *
 * This implementation chooses **①** (which is what `domain.md` I-29's "how to assert" specifies):
 * any `decide` call that fails to atomically transition the request out of `paused` returns
 * `APPROVAL_STATUS_CHANGED`, with **no duplicate-retry detection**. This is a registered
 * simplification that differs literally from the "idempotent replay" sentence in the contract
 * comment -- the real behavioral choice should be re-evaluated once the contract gains an
 * idempotency key field, rather than silently treating "looks like a retry" as a retry (which
 * would bet a security boundary on a heuristic).
 */
import type { OrgId } from "../../domain/org-id";
import { modelPolicyViolation, type ApprovalDataScopeT } from "../../domain/chat/approval-gate";
import type { ApprovalRequestRow, ChatRepository } from "./ports";
import type { ApprovalModelRegistryReader } from "./approval-model-registry";
import type { ProvenanceWriter } from "../provenance/ports";
import type { IdFactory } from "../artifact/ports";
import type { Clock } from "../auth/ports";
import { DEFAULT_ETA_MINUTES, ModelPolicyViolationError, RegistryUnavailableError } from "./create-approval-request";

export class ApprovalNotFoundError extends Error {
  constructor() {
    super("approval_not_found");
  }
}

/** See file header: under this implementation, "no longer paused" always takes this exit without retry detection. */
export class ApprovalStatusChangedError extends Error {
  constructor() {
    super("approval_status_changed");
  }
}

export class ApprovalExpiredError extends Error {
  constructor() {
    super("approval_expired");
  }
}

export interface DecideApprovalDeps {
  readonly chat: ChatRepository;
  readonly registry: ApprovalModelRegistryReader;
  readonly provenance: ProvenanceWriter;
  readonly ids: IdFactory;
  readonly clock: Clock;
}

export interface DecideApprovalInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly requestId: string;
  readonly exit: "approve" | "reparam" | "decline";
  readonly newModels: readonly string[] | null;
  readonly newBudget: { readonly tokens: number; readonly amount: number; readonly currency: string } | null;
  readonly newDataScope: readonly ApprovalDataScopeT[] | null;
}

export interface DecideApprovalResult {
  readonly taskId: string | null;
  readonly etaMinutes: number | null;
  readonly newRequestId: string | null;
  readonly supersedesRequestId: string | null;
  readonly auditEventId: string;
}

async function expireIfDue(
  deps: DecideApprovalDeps,
  orgId: OrgId,
  row: ApprovalRequestRow,
): Promise<ApprovalRequestRow> {
  if (row.status !== "paused") return row;
  if (deps.clock.now().toISOString() < row.expiresAt) return row;
  const expired = await deps.chat.decideApprovalRequest(orgId, row.id, { kind: "expire" });
  return expired ?? row;
}

export async function decideApproval(
  deps: DecideApprovalDeps,
  input: DecideApprovalInput,
): Promise<DecideApprovalResult> {
  const existing = await deps.chat.findApprovalRequest(input.orgId, input.requestId);
  if (existing === null) throw new ApprovalNotFoundError();

  const current = await expireIfDue(deps, input.orgId, existing);
  if (current.status === "expired" && existing.status === "paused") {
    // Just discovered and transitioned to expired by this call -- this decide targets an already-expired card.
    throw new ApprovalExpiredError();
  }
  if (current.status !== "paused") throw new ApprovalStatusChangedError();

  if (input.exit === "decline") {
    const updated = await deps.chat.decideApprovalRequest(input.orgId, input.requestId, {
      kind: "decline",
      decidedBy: input.actorId,
    });
    if (updated === null) throw new ApprovalStatusChangedError();
    const auditEventId = await deps.provenance.append({
      orgId: input.orgId,
      type: "approval-decided",
      actorId: input.actorId,
      target: { kind: "thread", id: findThreadIdPlaceholder(current) },
      detail: { requestId: input.requestId, exit: "decline" },
    });
    // decline: **action never executes** (verbatim from contract) -- no taskId, no etaMinutes.
    return { taskId: null, etaMinutes: null, newRequestId: null, supersedesRequestId: null, auditEventId };
  }

  // Both approve and reparam re-run model policy validation: reparam may introduce new models/dataScope,
  // and approve may be processed after dataScope policy criteria changed -- never reuse creation-time
  // decisions; evaluate fresh (I-32 server-side enforcement does not weaken just because a card already exists).
  const effectiveModelIds = input.newModels ?? current.proposedModels;
  const effectiveDataScope = input.newDataScope ?? current.dataScope;
  const rows = await deps.registry.findModels(input.orgId, effectiveModelIds);
  const byId = new Map(rows.map((r) => [r.modelId, r] as const));
  for (const id of effectiveModelIds) {
    if (!byId.has(id)) throw new RegistryUnavailableError();
  }
  const violation = modelPolicyViolation(effectiveDataScope, rows);
  if (violation !== null) throw new ModelPolicyViolationError(violation);

  if (input.exit === "approve") {
    const taskId = deps.ids.next("task");
    const updated = await deps.chat.decideApprovalRequest(input.orgId, input.requestId, {
      kind: "approve",
      decidedBy: input.actorId,
      taskId,
    });
    if (updated === null) throw new ApprovalStatusChangedError();
    // ⚠ 11-task queue is not yet landed (see migration header) -- the "task" here is a minimal placeholder
    //   within F112 scope, not a real orchestration system. `TASK_QUEUE_UNAVAILABLE` is structurally
    //   unreachable here: this write is a standalone DB write outside the approval transition tx, not yet wired to a real queue.
    await deps.chat.createBackgroundTask(input.orgId, {
      taskId,
      approvalRequestId: input.requestId,
      etaMinutes: DEFAULT_ETA_MINUTES,
    });
    const auditEventId = await deps.provenance.append({
      orgId: input.orgId,
      type: "approval-decided",
      actorId: input.actorId,
      target: { kind: "thread", id: findThreadIdPlaceholder(current) },
      detail: { requestId: input.requestId, exit: "approve", taskId },
    });
    return {
      taskId,
      etaMinutes: DEFAULT_ETA_MINUTES,
      newRequestId: null,
      supersedesRequestId: null,
      auditEventId,
    };
  }

  // reparam: creates a new request; archives the original as reparamed with bytes unchanged (I-30).
  const newRequestId = deps.ids.next("appr");
  const now = deps.clock.now();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
  const updated = await deps.chat.decideApprovalRequest(input.orgId, input.requestId, {
    kind: "reparam",
    decidedBy: input.actorId,
    newRequest: {
      id: newRequestId,
      threadId: current.threadId,
      agentId: current.agentId,
      action: current.action,
      callChain: current.callChain,
      proposedModels: effectiveModelIds,
      dataScope: effectiveDataScope,
      estimatedTokens: input.newBudget?.tokens ?? current.estimatedTokens,
      expiresAt,
    },
  });
  if (updated === null) throw new ApprovalStatusChangedError();
  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "approval-decided",
    actorId: input.actorId,
    target: { kind: "thread", id: findThreadIdPlaceholder(current) },
    detail: { requestId: input.requestId, exit: "reparam", newRequestId },
  });
  return {
    taskId: null,
    etaMinutes: null,
    newRequestId,
    supersedesRequestId: input.requestId,
    auditEventId,
  };
}

/** Helper so each `provenance.append` call site above doesn't repeat destructuring. */
function findThreadIdPlaceholder(row: ApprovalRequestRow): string {
  return row.threadId;
}
