/**
 * Thread card badges -- single computation point (chat bundle `domain.md` I-13 / I-14 / I-15, uc-8-1 R7).
 *
 * ## Single-source derivation (I-13)
 *
 * `review-pending` membership is determined solely by `messageBadges()`; the thread card count
 * (`reviewPendingCount`) and message detail badges are two projections of that same function,
 * enforced statically by `tests/chat/thread-badge-single-source.test.ts`.
 *
 * ## I-14: `transcribing` is live state, never inferred from timestamps
 *
 * `transcribing` comes from an actual active `chat_transcript_sessions` row (`stopped_at IS NULL`).
 * This module deliberately does not accept `lastActivityAt` so it cannot infer state from recency.
 *
 * ## Contract projection note
 *
 * `chat.ThreadCard.badges` is `.strict()` over `MessageBadge` (`degraded` | `review-pending`).
 * `transcribing` and `archived` are computed faithfully in `ThreadBadgeState`, while
 * `toContractBadges()` projects only what `MessageBadge` can represent.
 * Issue #2094 updated `ThreadCard` (replacing `agentSummary` with `status` + `artifactCount`)
 * under explicit 2026-08-26 human ruling (resolving `design-signoff.md` S-06).
 */
import { chat as C, wave2Runtime as W } from "@repo/contracts";
import type { z } from "zod";

export type MessageBadge = z.infer<typeof C.MessageBadge>;
/** #2094: thread card status derived directly from contract `ThreadCardStatus`. */
export type ThreadCardStatus = z.infer<typeof C.ThreadCardStatus>;
/**
 * #2094: latest run status derived directly from contract `AgentRunStatus` so any newly added
 * status triggers a compile-time exhaustiveness error in `threadCardStatus()`.
 */
export type AgentRunStatusFact = z.infer<typeof W.AgentRunStatus>;

/** Minimal message facts required for badge computation. */
export interface BadgeMessageFacts {
  readonly id: string;
  readonly reviewPending: boolean;
  /** Degraded run badge (produced by F110). */
  readonly degraded?: boolean;
}

/**
 * Computes badges for a single message -- sole computation point across list and detail views.
 */
export function messageBadges(m: BadgeMessageFacts): MessageBadge[] {
  const badges: MessageBadge[] = [];
  if (m.degraded === true) badges.push("degraded");
  if (m.reviewPending) badges.push("review-pending");
  return badges;
}

/** Read the canonical badge decision when publishing a message outside the workspace. */
export function isMessageAwaitingReview(m: BadgeMessageFacts): boolean {
  return messageBadges(m).includes("review-pending");
}

/**
 * Counts messages awaiting review by projecting `messageBadges` (not reading `m.reviewPending`
 * directly) so there is only one definition of "awaiting review".
 */
export function reviewPendingCount(messages: readonly BadgeMessageFacts[]): number {
  return messages.filter((m) => messageBadges(m).includes("review-pending")).length;
}

/** Full badge state for a thread (all first-class uc-8-1 R7 flags). */
export interface ThreadBadgeState {
  /** Number of messages awaiting review (`reviewPendingCount` over visible messages). */
  readonly reviewPending: number;
  /** Live transcription active (`stopped_at IS NULL`), independent of message timestamps (I-14). */
  readonly transcribing: boolean;
  /** Thread is archived (read-only, excluded from default listing, I-15). */
  readonly archived: boolean;
}

/**
 * #2094: `agentCount` / `speakingAgentIds` were removed along with `threadAgentSummary()`
 * (eliminating an unused count and per-thread queries on the list view).
 */
export interface ThreadBadgeInput {
  readonly messages: readonly BadgeMessageFacts[];
  /** Whether this thread has an unstopped transcription session (live fact, not inferred, I-14). */
  readonly transcribing: boolean;
  readonly archived: boolean;
}

export function threadBadgeState(input: ThreadBadgeInput): ThreadBadgeState {
  return {
    reviewPending: reviewPendingCount(input.messages),
    transcribing: input.transcribing,
    archived: input.archived,
  };
}

/**
 * Projects `ThreadBadgeState` onto contract `ThreadCard.badges` (`MessageBadge[]`).
 * Only `review-pending` fits the strict `MessageBadge` enum; `transcribing` and `archived`
 * are never shoehorned into invalid enum values.
 */
export function toContractBadges(state: ThreadBadgeState): MessageBadge[] {
  return state.reviewPending > 0 ? ["review-pending"] : [];
}

/**
 * `ThreadCard.status` -- sole derivation rule (#2094, human ruling resolving #2068 and S-06).
 *
 * Replaces `threadAgentSummary()` with factual status derived strictly from whether the thread
 * has messages and the latest `agent_runs.status` (no timestamps or recency heuristics):
 *   - no messages and no live run                    => `not-started`
 *   - latest run `queued`/`running`/`writeback_pending` => `running`
 *   - latest run `awaiting_tool_permission`          => `awaiting-approval`
 *   - latest run `cancelled` / `paused` / `failed`   => matching status
 *   - latest run `succeeded` or no run with messages => `done`
 *
 * Returns a domain enum (never localized UI strings; display labels live in `THREAD_STATUS_LABEL`).
 */
/**
 * Whether the thread currently has an in-flight run. Exhaustive `switch` over `AgentRunStatus`
 * ensures newly added statuses fail compilation instead of silently defaulting to inactive.
 */
function hasLiveRun(status: AgentRunStatusFact | null): boolean {
  switch (status) {
    case "queued":
    case "running":
    case "writeback_pending":
    case "awaiting_tool_permission":
    case "paused":
      return true;
    case "succeeded":
    case "failed":
    case "cancelled":
    case null:
    case undefined:
      return false;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

export function threadCardStatus(input: {
  /** Whether the thread has any visible messages. */
  readonly hasMessages: boolean;
  /** Latest `agent_runs.status` for this thread, or `null` if never run. */
  readonly latestRunStatus: AgentRunStatusFact | null;
}): ThreadCardStatus {
  // #3120: `!hasMessages` alone is insufficient for `not-started` — there must also be no
  // live run. During the window after `acceptHumanMessage` while a run is already active,
  // returning `not-started` caused "New Chat" (`handleCreate`) to reuse the busy thread and
  // inject the next prompt as a mid-run interjection. Terminal runs without visible messages
  // remain `not-started` and safely reusable.
  if (!input.hasMessages && !hasLiveRun(input.latestRunStatus)) return "not-started";
  switch (input.latestRunStatus) {
    case "queued":
    case "running":
    case "writeback_pending":
      return "running";
    case "awaiting_tool_permission":
      return "awaiting-approval";
    case "cancelled":
      return "cancelled";
    case "paused":
      return "paused";
    case "failed":
      return "failed";
    case "succeeded":
    case null:
    case undefined:
      return "done";
    default: {
      // Compile-time error if a new enum member is added without handling it here.
      const exhaustive: never = input.latestRunStatus;
      return exhaustive;
    }
  }
}
