/**
 * F115 -- preset dispatch scope validation (chat bundle `domain.md` I-40, uc-8-4 UC-24).
 *
 * ⚠ Pure unit-testable logic with no DB dependency (issue #74).
 *
 * ## What this module does NOT do
 *
 * Org/project visibility facts for each agent/skill are fetched by the caller (same discipline
 * as `resolveVisibility` consuming `authorize()`): this module is the single convergence point
 * that rejects the entire dispatch if any resource is out of scope and reports the first violation.
 *
 * ## I-40 hard requirements
 *
 * 1. Out-of-scope resources are rejected at dispatch time (`application/chat/dispatch-preset.ts`
 *    calls this before writing anything).
 * 2. Atomicity: because this is pure and side-effect-free, no partial instances or notifications
 *    are created on rejection.
 */

export type PresetResourceKind = "agent" | "skill";

/**
 * Visibility fact for one resource (agent or skill) relative to the dispatch targets,
 * precomputed by the caller from org + project configuration.
 */
export interface PresetResourceScopeFact {
  readonly kind: PresetResourceKind;
  readonly id: string;
  readonly visibleToTargets: boolean;
  /** Restricting layer when `visibleToTargets` is false (required by I-40); ignored when true. */
  readonly deniedLayer: "organization" | "project";
}

export type PresetDispatchScopeDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly kind: PresetResourceKind;
      readonly id: string;
      readonly deniedLayer: "organization" | "project";
    };

/**
 * Checks each resource in order and returns on the first out-of-scope entry with its
 * identifying details (`AGENT_OUT_OF_SCOPE` / `SKILL_OUT_OF_SCOPE` + `deniedLayer`).
 */
export function checkPresetDispatchScope(
  resources: readonly PresetResourceScopeFact[],
): PresetDispatchScopeDecision {
  for (const r of resources) {
    if (!r.visibleToTargets) {
      return { allowed: false, kind: r.kind, id: r.id, deniedLayer: r.deniedLayer };
    }
  }
  return { allowed: true };
}

/** Dispatch targets: plenary, specific groups, and/or specific roles (matches `dispatchPreset.in.targets`). */
export interface PresetDispatchTargets {
  readonly plenary: boolean;
  readonly groupIds: readonly string[];
  readonly roles: readonly string[];
}

/**
 * Order-independent idempotency fingerprint for `targets` (so `{groupIds:[a,b]}` and
 * `{groupIds:[b,a]}` collapse to the same `dispatchId` for identical `(presetId, targets, version)`).
 */
export function presetTargetsFingerprint(targets: PresetDispatchTargets): string {
  return JSON.stringify({
    plenary: targets.plenary,
    groupIds: [...targets.groupIds].sort(),
    roles: [...targets.roles].sort(),
  });
}
