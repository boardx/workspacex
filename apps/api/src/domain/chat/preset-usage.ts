/**
 * F115 -- preset usage count = real started instances (chat bundle `domain.md` I-38, uc-8-4 UC-26).
 *
 * ⚠ Pure unit-testable logic with no DB dependency (issue #74). Single computation point
 *   so callers never recount separately (same discipline as `agent-presence.ts`).
 *
 * ## Why NOT dispatch target count
 *
 * Dispatching a preset lists it for opt-in without creating instances (`dispatchPreset`).
 * `usageCount` reflects actual `startPresetInstance` rows (e.g. dispatched to 10, started
 * by 3 => `usageCount === 3`).
 *
 * ## Why deduplicate here as well
 *
 * Even though the repository enforces `UNIQUE (preset_id, started_by)` for idempotency,
 * deduplicating by `startedBy` here protects the count if a bulk-import path ever bypasses it.
 */

/** Minimal instance row fields needed for usage counting. */
export interface PresetInstanceRow {
  readonly instanceId: string;
  readonly startedBy: string;
}

/**
 * Deduplicates instances by `startedBy`, preserving each actor's first row to match
 * idempotent `startPresetInstance` semantics.
 */
export function dedupeInstancesByActor(
  instances: readonly PresetInstanceRow[],
): readonly PresetInstanceRow[] {
  const seen = new Map<string, PresetInstanceRow>();
  for (const inst of instances) {
    if (!seen.has(inst.startedBy)) seen.set(inst.startedBy, inst);
  }
  return [...seen.values()];
}

/** Single computation point for I-38: `usageCount` equals the deduplicated instance count. */
export function presetUsageCount(instances: readonly PresetInstanceRow[]): number {
  return dedupeInstancesByActor(instances).length;
}
