/**
 * UC-P7 `advanceAgendaSegment` -- maps the four advance actions (advance / closeEarly /
 * skip / merge) to their terminal states and whether `mergedInto` is required. Pure functions,
 * no repository or permission checks — kept here as a closed table for easy verification.
 *
 * ## Why four actions map to two terminal states
 *
 * `AgendaSegmentState` has four values (`pending/active/closed/skipped`, I-P43), while
 * `AgendaSegmentAdvanceAction` has four verbs (Q-2 #2 B):
 *   - `advance` and `closeEarly` share the DB terminal state `closed` — they differ only
 *     in the audit action recorded (normal completion vs early close), not as separate states.
 *   - `skip` lands on `skipped`.
 *   - `merge` lands on `closed` and requires `mergedInto` (semantically "content folded
 *     elsewhere and closed normally", rather than skipped).
 */
import type { z } from "zod";
import { project } from "@repo/contracts";

export type AgendaSegmentAdvanceAction = z.infer<typeof project.AgendaSegmentAdvanceAction>;
export type AgendaSegmentState = z.infer<typeof project.AgendaSegmentState>;

/** Terminal states produced by this operation (I-P43: `mergedInto` must be null on non-terminal states). */
export type AgendaSegmentTerminalState = Extract<AgendaSegmentState, "closed" | "skipped">;

/** Exhaustive closed mapping from the four advance actions to their terminal states. */
export const ADVANCE_ACTION_TARGET_STATE: Readonly<
  Record<AgendaSegmentAdvanceAction, AgendaSegmentTerminalState>
> = {
  advance: "closed",
  closeEarly: "closed",
  skip: "skipped",
  merge: "closed",
} as const;

export function targetStateFor(action: AgendaSegmentAdvanceAction): AgendaSegmentTerminalState {
  return ADVANCE_ACTION_TARGET_STATE[action];
}

/** Only `merge` requires a non-null `mergeIntoSegmentId` (per contract `advanceAgendaSegment.in`). */
export function requiresMergeTarget(action: AgendaSegmentAdvanceAction): boolean {
  return action === "merge";
}

/** `closed` / `skipped` are terminal: calling any action on them again yields `SEGMENT_TERMINAL` (I-P43). */
export function isTerminalState(state: AgendaSegmentState): boolean {
  return state === "closed" || state === "skipped";
}
