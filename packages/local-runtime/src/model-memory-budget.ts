/**
 * Memory cap policy for resident models — **pure policy, no process I/O**, so it can be unit-tested
 * directly.
 *
 * ## Why this is needed
 * Measured 2026-09-23: the model runner **grows by ~70 MB per request and does not release it**.
 * Six consecutive requests on the same machine/model pushed physical footprint monotonically from
 * 3.95 GB to 4.36 GB; on a 16 GB machine used over several days it reached **9,729 MB — 61% of
 * total RAM**. This is Ollama runner's own behavior and we cannot change it, but we can unload the
 * model before it grows out of bounds — the next request pays one cold load (~2.1–2.4 s measured)
 * and returns to a clean baseline.
 *
 * R1 changed keep-alive from 24h to 30m, bounding **idle** memory; this bounds **in-session**
 * memory. They govern different time windows.
 *
 * ## How the budget is computed (scorecard requires explaining our math)
 * LM Studio's memory guard is simultaneously its most praised feature and its top complaint because
 * it blocks without explaining why. Here the budget is a transparent formula we also show to users.
 */

const GB = 1024 ** 3;

export interface BudgetInputs {
  /** Total physical RAM of the machine in bytes. */
  readonly totalBytes: number;
  /** Resident bytes right after model load, before request-driven growth. */
  readonly freshBytes: number;
}

/**
 * Budget = 35% of total RAM, floored at `freshBytes + 1 GB` and capped at 8 GB.
 *
 * - **35%**: Local edition is not the only app on the machine; users also run browsers and editors.
 * - **Floor (`freshBytes + 1 GB`)**: anything lower would trigger unload right after load, causing
 *   thrashing cold loads.
 * - **Cap (8 GB)**: higher stops being a guard and becomes unbounded growth; even on a 64 GB
 *   machine it should not grow to 22 GB.
 */
export function memoryBudgetBytes(i: BudgetInputs): number {
  const share = i.totalBytes * 0.35;
  const floor = i.freshBytes + GB;
  const ceil = 8 * GB;
  return Math.min(Math.max(share, floor), ceil);
}

/** State the formula itself, not just "over budget". */
export function explainBudget(i: BudgetInputs): string {
  const b = memoryBudgetBytes(i);
  const g = (n: number): string => `${(n / GB).toFixed(1)} GB`;
  return `预算 ${g(b)} = 整机 ${g(i.totalBytes)} 的 35%，下限「刚加载完 ${g(i.freshBytes)} + 1 GB」，上限 8 GB。`;
}

export type BudgetDecision =
  | { readonly action: "keep" }
  | { readonly action: "unload"; readonly reason: string };

/**
 * Decide whether to unload the model now.
 *
 * ⚠ **Never unload during generation**: aborting an in-flight response is far worse than using a
 *   few extra GB.
 * ⚠ Do not unload again right after unloading: a memory-constrained machine would thrash in an
 *   unload/reload loop.
 */
export function decideUnload(o: {
  readonly currentBytes: number;
  readonly budgetBytes: number;
  readonly busy: boolean;
  readonly now: number;
  readonly lastUnloadAt: number | null;
  readonly cooldownMs?: number;
}): BudgetDecision {
  const cooldown = o.cooldownMs ?? 5 * 60_000;
  if (o.busy) return { action: "keep" };
  if (o.lastUnloadAt !== null && o.now - o.lastUnloadAt < cooldown) return { action: "keep" };
  if (o.currentBytes <= o.budgetBytes) return { action: "keep" };
  const g = (n: number): string => `${(n / GB).toFixed(1)} GB`;
  return {
    action: "unload",
    reason: `模型常驻已涨到 ${g(o.currentBytes)}，超过 ${g(o.budgetBytes)} 的预算，先把它卸掉；下一次提问会多等约两秒。`,
  };
}

/** The subset of `/api/ps` fields we need. */
export interface LoadedModel {
  readonly name: string;
  readonly sizeBytes: number;
  /** ISO timestamp when Ollama plans to expire/unload the model. */
  readonly expiresAt: string | null;
}

/** Parse `/api/ps` response. Return empty array on unexpected shapes; do not guess. */
export function parsePs(body: unknown): readonly LoadedModel[] {
  if (body === null || typeof body !== "object") return [];
  const models = (body as { models?: unknown }).models;
  if (!Array.isArray(models)) return [];
  const out: LoadedModel[] = [];
  for (const m of models) {
    if (m === null || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    if (typeof o.name !== "string" || typeof o.size !== "number") continue;
    out.push({
      name: o.name,
      sizeBytes: o.size,
      expiresAt: typeof o.expires_at === "string" ? o.expires_at : null,
    });
  }
  return out;
}

/**
 * Derive idle duration from the expiry timestamp.
 *
 * Every request pushes Ollama's expiry to `now + keepAlive`, so
 * `idleMs = keepAlive - (expiresAt - now)`. This reuses data we already fetch without probing
 * process CPU or guessing the runner PID.
 *
 * Returns null if unparseable — **treat null as "possibly busy"**, never as "long idle".
 */
export function idleMsFromExpiry(expiresAt: string | null, keepAliveMs: number, now: number): number | null {
  if (expiresAt === null) return null;
  const t = Date.parse(expiresAt);
  if (!Number.isFinite(t)) return null;
  return keepAliveMs - (t - now);
}

/** If used within this window, treat as potentially generating and do not unload. */
export const RECENTLY_USED_MS = 120_000;
