/**
 * Thread time grouping -- Today / This Week / Earlier (uc-8-1 R3 / contract `listThreads`).
 *
 * ## Origin of the "Earlier" bucket (`domain.md` open item #11, resolved 2026-09-07)
 *
 * Previously threads older than the current ISO week returned `null` and disappeared on
 * Mondays (issues #2894 / #2898). Per 2026-09-07 human ruling, all historical threads must
 * remain browsable, so this function never returns `null` — anything before this week goes
 * into the "Earlier" bucket.
 *
 * ## Pure function (UTC)
 *
 * Callers supply `now` via the `Clock` port for deterministic boundary tests. Grouping uses
 * UTC until a user-timezone source of truth exists.
 */
import { z } from "zod";
import { chat as C } from "@repo/contracts";

/** Derived from contract `ThreadGroupLabel` (single source of truth). */
export type ThreadGroupLabel = z.infer<typeof C.ThreadGroupLabel>;

/** UTC calendar day index (1970-01-01 = 0). */
function utcDayIndex(d: Date): number {
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000);
}

/**
 * Day index of the ISO-8601 week's Monday. Maps `getUTCDay() === 0` (Sunday) to 7 so Sundays
 * belong to the ending week rather than the upcoming week.
 */
function isoWeekStartIndex(d: Date): number {
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  return utcDayIndex(d) - (dow - 1);
}

/**
 * Assigns a thread to its time group; never returns `null` (pre-current-week threads go to "Earlier").
 */
export function threadGroupLabel(lastActivityAt: Date, now: Date): ThreadGroupLabel {
  const day = utcDayIndex(lastActivityAt);
  const today = utcDayIndex(now);
  if (day === today) return "今天";
  // Treat future timestamps (clock skew / seeded data) as Today rather than dropping the thread.
  if (day > today) return "今天";
  return isoWeekStartIndex(lastActivityAt) === isoWeekStartIndex(now) ? "本周" : "更早";
}

/** Fixed order of the three groups; empty groups are kept so group headers stay pinned (uc-8-1 R8). */
export const THREAD_GROUP_ORDER: readonly ThreadGroupLabel[] = ["今天", "本周", "更早"];
