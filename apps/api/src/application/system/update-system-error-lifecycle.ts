/**
 * `updateSystemErrorLifecycle` -- Lifecycle (status/reason/dev notes) and tag updates for system errors.
 *
 * 2026-09-03 human requirement: system errors should support "move to next step" (move to dev /
 * archive as won't-do) and tag filtering just like bug feedback. Scope explicitly does **not**
 * mirror `product_feedback`: no submitter to notify, no GitHub issue created, no separate status
 * history table -- same discipline as migration `20260903120000_error_logs_lifecycle_tags.sql`.
 *
 * ## State machine
 *
 * pending -> [in_dev, wont_do]
 * in_dev -> [pending, wont_do]
 * wont_do -> [pending] (can be reopened after archiving)
 *
 * ## Fixes for two blockers from 2026-09-03 independent review (PR #2590) -- see migration header #1/#2
 *
 * ### 1. "wont_do must have an archive reason" is a final-state invariant, not a transition-only check
 *
 * The old version only checked when `isTransition` was true, leaving two loopholes: idempotent
 * replay (target status == current status, but caller passes `statusReason: null`), and partial
 * updates like "tags only" smuggling in a different `statusReason`. Fix: **forbid submitting
 * `statusReason` without `status`** -- `REASON_REQUIRES_STATUS`, closing the entire class of
 * "partial update bypassing the invariant" at the contract level rather than leaving a seemingly
 * safe bypassable branch. Whenever `status` changes (or is reasserted), a final status of `wont_do`
 * requires a non-empty reason, and any other final status **forcibly clears** the old reason --
 * also answering "should reverting to pending keep the old archive reason?": no, the reason belongs
 * solely to `wont_do`; once reopened it is no longer archived. DB also enforces this with a CHECK
 * constraint (see migration).
 *
 * ### 2. Read-modify-write TOCTOU / lost update
 *
 * `getLifecycle()` (pre-check) and `updateLifecycle()` (write) are not in one atomic operation, so
 * two concurrent requests could read the same snapshot. Fix is not locking+retrying, but making the
 * **write itself** both a field-level partial update (touching only columns the caller explicitly
 * modifies; see port header) and optimistically locked on `status` changes (`expectedStatus`; see
 * port and migration headers) -- requests that don't change `status` need no guard (they never touch
 * that column, so they cannot overwrite another transition); requests that do change `status` get
 * `null` from `repo.updateLifecycle` on CAS miss and throw `SystemErrorConcurrentUpdateError`, so
 * the caller (frontend) refreshes and retries instead of silently overwriting a stale state.
 */
import { normalizeInboxTags } from "../../domain/inbox/tags";
import { randomUUID } from "node:crypto";
import type { ErrorLogPort, ErrorLogStatus } from "../ports/error-log.port";

export const ALLOWED_SYSTEM_ERROR_TRANSITIONS: Record<ErrorLogStatus, readonly ErrorLogStatus[]> = {
  待处理: ["已转入开发", "不做"],
  已转入开发: ["待处理", "不做"],
  不做: ["待处理"],
};

export class SystemErrorNotFoundError extends Error {}
export class SystemErrorReasonRequiredError extends Error {}
/** `statusReason` was submitted without `status` in the same request -- see file header #1. */
export class SystemErrorReasonRequiresStatusError extends Error {}
export class SystemErrorIllegalTransitionError extends Error {
  constructor(readonly from: ErrorLogStatus, readonly to: ErrorLogStatus) {
    super(`illegal system error transition: ${from} -> ${to}`);
  }
}
/** Optimistic lock miss (concurrent conflict)—see file header ②. */
export class SystemErrorConcurrentUpdateError extends Error {}

export interface UpdateSystemErrorLifecycleInput {
  readonly id: string;
  /** Omitted = do not change status; only update devNote/tags. */
  readonly status?: ErrorLogStatus;
  /** Must be submitted together with `status`—see file header ①; submitting alone is rejected (`REASON_REQUIRES_STATUS`). */
  readonly statusReason?: string | null;
  readonly devNote?: string | null;
  readonly tags?: readonly string[];
  /**
   * B3.3: Record real status transitions into `system_error_status_events`. Optional—when omitted,
   * simply skips event logging (status itself is still written normally; see `repo.appendStatusEvent?.()` below),
   * rather than rejecting the whole request: the event log is an audit bonus, not a precondition for the transition to take effect.
   */
  readonly actorId?: string;
}

export interface UpdateSystemErrorLifecycleResult {
  readonly id: string;
  readonly status: ErrorLogStatus;
  readonly statusReason: string | null;
  readonly devNote: string | null;
  readonly tags: readonly string[];
}

export async function updateSystemErrorLifecycle(
  repo: ErrorLogPort,
  input: UpdateSystemErrorLifecycleInput,
): Promise<UpdateSystemErrorLifecycleResult> {
  const current = await repo.getLifecycle(input.id);
  if (current === null) throw new SystemErrorNotFoundError();

  const changingStatus = input.status !== undefined;

  // See file header ①: a request without status (pure tag/devNote edit) must not carry statusReason—
  // this is the root guard against "partial updates bypassing terminal-state invariants", not a minor check.
  if (!changingStatus && input.statusReason !== undefined) {
    throw new SystemErrorReasonRequiresStatusError();
  }

  let nextStatusReason: string | null | undefined; // undefined = this request does not touch this column
  if (changingStatus) {
    const targetStatus = input.status as ErrorLogStatus;
    if (targetStatus !== current.status) {
      const allowed = ALLOWED_SYSTEM_ERROR_TRANSITIONS[current.status];
      if (!allowed.includes(targetStatus)) {
        throw new SystemErrorIllegalTransitionError(current.status, targetStatus);
      }
    }
    if (targetStatus === "不做") {
      const reason = input.statusReason ?? null;
      if ((reason ?? "").trim() === "") throw new SystemErrorReasonRequiredError();
      nextStatusReason = reason;
    } else {
      // Terminal state is not "wont_fix"—force-clear stale reason; see file header ①.
      nextStatusReason = null;
    }
  }

  const written = await repo.updateLifecycle(input.id, {
    expectedStatus: changingStatus ? current.status : null,
    status: changingStatus ? (input.status as ErrorLogStatus) : undefined,
    statusReason: nextStatusReason,
    devNote: input.devNote,
    // 2026-09-08 — shares the same tag normalization rule as the inbox side table (trim/drop-empty/dedupe).
    tags: input.tags === undefined ? undefined : normalizeInboxTags(input.tags),
  });
  if (written === null) throw new SystemErrorConcurrentUpdateError();

  // B3.3: only log an event row when this request **actually** changed status—partial edits that don't change status
  // (pure tags/notes) must not emit a no-op "X to X" transition. Best-effort: non-blocking,
  // no retries, and failure does not affect the already-written status (same discipline as `markStatusEventNotified`;
  // see the same rationale in `application/feedback/ports.ts` header comment).
  if (changingStatus && input.actorId !== undefined && (input.status as ErrorLogStatus) !== current.status) {
    void repo
      .appendStatusEvent?.({
        id: randomUUID(),
        errorLogId: input.id,
        fromStatus: current.status,
        toStatus: input.status as ErrorLogStatus,
        reason: nextStatusReason ?? null,
        actorId: input.actorId,
      })
      .catch(() => undefined);
  }

  return { id: input.id, ...written };
}
