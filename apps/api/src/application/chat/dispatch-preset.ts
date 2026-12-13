/**
 * `dispatchPreset` -- Dispatch preset: facilitator → groupLead/member (F115 · uc-8-4 UC-24 · I-40).
 *
 * ⚠ Three verbatim fixed semantics (contract `dispatchPreset` comment, prototype-level, not TBD):
 *   ① Direction is always facilitator → groupLead/member;
 *   ② Dispatch **creates no instances** -- `out` has only `targetCount`, never `createdInstanceIds`;
 *   ③ This is "shelving for pickup", not pushing -- instances are only started by the user via `startPresetInstance`.
 *
 * ## Out-of-scope rejection happens at this layer, not after dispatch (I-40)
 *
 * Validation occurs **before any write**: compute visibility facts for every referenced resource
 * and pass them to the pure function `checkPresetDispatchScope` (sole convergence point in domain).
 * If it rejects, throw immediately before a single `recordDispatch` runs -- that is the code shape
 * of "atomicity: on rejection, no partial instances created or partial notifications sent" (and this
 * function never creates instances anyway, see above).
 *
 * ## Known simplification: `visibleToTargets` currently only answers "exists in org catalog"
 *
 * `checkPresetDispatchScope` expects "is this resource visible to the dispatch targets", whose real
 * data comes from org-level visibility scope config (03-skill/04-agent, phase-00 F15) --
 * `feature_list.json` F115 notes mark this cross-slice dependency "TBD", and this repo does not
 * implement that config yet (same situation as F110's `org_agents` placeholder catalog). For now,
 * presence in the `org_agents`/`org_skills` placeholder catalog is the only available visibility
 * fact, so `deniedLayer` is always `"organization"` -- **this is a registered simplification, not
 * a final decision**: once F15 lands, replace `findOutOfScopeResource` with real target-scoped
 * evaluation capable of producing `"project"`-layer denials (e.g. "team-only skill dispatched to another group").
 */
import type { OrgId } from "../../domain/org-id";
import { checkPresetDispatchScope, presetTargetsFingerprint } from "../../domain/chat/preset-dispatch-scope";
import type { IdentityRepository } from "../identity/ports";
import type { ChatPresetRepository } from "./ports";

export class NoProjectRoleError extends Error {
  constructor() {
    super("no_project_role");
  }
}
export class PresetNotFoundError extends Error {
  constructor() {
    super("preset_not_found");
  }
}
export class PresetVersionChangedError extends Error {
  constructor() {
    super("version_changed");
  }
}
export class AgentOutOfScopeError extends Error {
  constructor(public readonly resourceId: string) {
    super(`agent_out_of_scope:${resourceId}`);
  }
}
export class SkillOutOfScopeError extends Error {
  constructor(public readonly resourceId: string) {
    super(`skill_out_of_scope:${resourceId}`);
  }
}

export interface DispatchPresetDeps {
  readonly repo: IdentityRepository;
  readonly chatPresets: ChatPresetRepository;
}

export interface DispatchPresetTargets {
  readonly plenary: boolean | null;
  readonly groupIds: readonly string[] | null;
  readonly roles: readonly string[] | null;
}

export interface DispatchPresetInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly presetId: string;
  readonly targets: DispatchPresetTargets;
  /** Caller's expected current version of the preset, part of replay detection (same semantics as `expectedVersion`). */
  readonly expectedVersion: number | null;
}

export interface DispatchPresetResult {
  readonly dispatchId: string;
  readonly targetCount: number;
}

export async function dispatchPreset(
  deps: DispatchPresetDeps,
  input: DispatchPresetInput,
): Promise<DispatchPresetResult> {
  const membership = await deps.repo.findProjectMembership(input.userId, input.projectId, input.orgId);
  if ((membership?.projectRole ?? null) !== "facilitator") throw new NoProjectRoleError();

  const preset = await deps.chatPresets.findPreset(input.orgId, input.presetId);
  if (preset === null) throw new PresetNotFoundError();
  if (input.expectedVersion !== null && input.expectedVersion !== preset.version) {
    throw new PresetVersionChangedError();
  }

  const targets = {
    plenary: input.targets.plenary ?? false,
    groupIds: input.targets.groupIds ?? [],
    roles: input.targets.roles ?? [],
  };

  // Reject out-of-scope targets here, before writing—see file header "Known simplifications" regarding visibleToTargets.
  const outOfScope = await deps.chatPresets.findOutOfScopeResource(
    input.orgId,
    preset.agents,
    preset.skills,
  );
  const decision = checkPresetDispatchScope(
    outOfScope === null
      ? []
      : [{ kind: outOfScope.kind, id: outOfScope.id, visibleToTargets: false, deniedLayer: "organization" }],
  );
  if (!decision.allowed) {
    if (decision.kind === "agent") throw new AgentOutOfScopeError(decision.id);
    throw new SkillOutOfScopeError(decision.id);
  }

  const fingerprint = presetTargetsFingerprint(targets);
  // Idempotent replay: re-dispatching the same (presetId, targets, version) returns the same dispatchId,
  // without creating a second dispatch record or recounting (recounting when headcount changes would produce a different
  // targetCount, making it no longer the "same dispatch").
  const existing = await deps.chatPresets.findExistingDispatch(
    input.orgId,
    input.presetId,
    fingerprint,
    preset.version,
  );
  if (existing !== null) return existing;

  const targetCount = await deps.chatPresets.countDispatchTargets(input.orgId, input.projectId, targets);
  const recorded = await deps.chatPresets.recordDispatch(
    input.orgId,
    input.presetId,
    fingerprint,
    preset.version,
    targetCount,
    targets,
  );
  return recorded;
}
