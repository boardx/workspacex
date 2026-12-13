/**
 * Right-rail five-tab counts -- single projection point (chat bundle `domain.md`, uc-8-2 UC-11 / R7 / V9 / V14).
 *
 * ## Always returns all five tabs
 *
 * Contract `chat.RightTab` is a closed five-value enum (`transcript`/`execution`/`insight`/
 * `artifact`/`material`), and V14 requires all five tabs to remain present even at 0 count
 * so empty state stays distinguishable from dependency failure.
 *
 * ## `hidden` vs `failed` are independent dimensions
 *
 * - `hidden`: business rule (E1: hide live `transcript` tab during `research` phase).
 * - `failed`: per-tab data source failure (isolated so one failed tab never breaks the others).
 *
 * ## Single counting responsibility (V9)
 *
 * Like `thread-badges.ts` and `agent-presence.ts`, this function projects caller-provided
 * counts without recounting lists.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";

export type RightTabKey = z.infer<typeof C.RightTab>;

/** Fixed order of the five tabs, matching contract `RightTab` enum declaration order. */
export const RIGHT_TAB_ORDER: readonly RightTabKey[] = [
  "transcript", "execution", "insight", "artifact", "material",
];

/** Precomputed counts for each tab supplied by the caller. */
export interface RightTabCounts {
  readonly transcript: number;
  readonly execution: number;
  readonly insight: number;
  readonly artifact: number;
  readonly material: number;
}

/** Per-tab dependency failure flags (defaults to `false`). */
export interface RightTabFailures {
  readonly transcript?: boolean;
  readonly execution?: boolean;
  readonly insight?: boolean;
  readonly artifact?: boolean;
  readonly material?: boolean;
}

export interface RightTabsInput {
  readonly counts: RightTabCounts;
  readonly failures?: RightTabFailures;
  /** E1: hide live transcript tab during the `research` phase. */
  readonly phase: "onsite" | "research";
}

export interface RightTabView {
  readonly tab: RightTabKey;
  readonly count: number;
  readonly failed: boolean;
  readonly hidden: boolean;
}

/**
 * Projects the five right-rail tabs in fixed contract order (always length 5).
 */
export function computeRightTabs(input: RightTabsInput): readonly RightTabView[] {
  const failures = input.failures ?? {};
  return RIGHT_TAB_ORDER.map((tab) => ({
    tab,
    count: input.counts[tab],
    failed: failures[tab] ?? false,
    // E1 is the sole hiding rule today; keep as a direct expression until a second rule exists.
    hidden: tab === "transcript" && input.phase === "research",
  }));
}
