/**
 * `upsertPreset` -- create / edit a preset (F115 · uc-8-4 UC-23).
 *
 * ⚠ **Both I-41 prohibitions are guaranteed by the contract shape, not an `if` in this function**:
 *   `upsertPreset.in` is a `.strict()` zod schema with only `openingPrompt` / `skills` / `agents` --
 *   there is no input slot for "pre-approving a high-impact action" or "bypassing permission/consent
 *   retrieval scope". `PRESET_PREAPPROVAL_FORBIDDEN` / `PRESET_SCOPE_BYPASS_FORBIDDEN` are therefore
 *   **structurally unreachable today**: this is intentional, not an omission. Once presets actually
 *   support a pre-configured action input (e.g., an approval template), those checks must live next
 *   to that new input rather than guessing a fake field here to guard a nonexistent attack surface.
 *   `ZodBodyPipe`'s `.strict()` check runs in the interface layer; this function does not repeat it.
 *
 * ## Only facilitators can author presets
 *
 * Contract `err` only lists `NO_PROJECT_ROLE` (no `NO_WRITE_ROLE`), unlike `mutateThread` --
 * preset authoring is a **facilitator-only** action (`domain.md` UC-23 `pre: facilitator`), not
 * "any role with write access".
 */
import type { OrgId } from "../../domain/org-id";
import type { IdFactory } from "../artifact/ports";
import type { IdentityRepository } from "../identity/ports";
import type { ChatPresetRepository } from "./ports";

export class NoProjectRoleError extends Error {
  constructor() {
    super("no_project_role");
  }
}
export class PresetVersionChangedError extends Error {
  constructor() {
    super("version_changed");
  }
}

export interface UpsertPresetDeps {
  readonly repo: IdentityRepository;
  readonly chatPresets: ChatPresetRepository;
  readonly presetIds: IdFactory;
}

export interface UpsertPresetInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly presetId: string | null;
  readonly openingPrompt: string;
  readonly skills: readonly string[];
  readonly agents: readonly string[];
  readonly expectedVersion: number | null;
}

export interface UpsertPresetResult {
  readonly presetId: string;
  readonly version: number;
}

export async function upsertPreset(
  deps: UpsertPresetDeps,
  input: UpsertPresetInput,
): Promise<UpsertPresetResult> {
  const membership = await deps.repo.findProjectMembership(input.userId, input.projectId, input.orgId);
  // uc-8-4 UC-23 `pre: facilitator` -- not "any role with write permission"; distinct from `mutateThread`'s
  // "anyone except observer" precondition, so do not merge them into one "who can write" check.
  if ((membership?.projectRole ?? null) !== "facilitator") throw new NoProjectRoleError();

  const isNew = input.presetId === null;
  const presetId = input.presetId ?? deps.presetIds.next("preset");
  const outcome = await deps.chatPresets.upsertPreset(input.orgId, input.projectId, {
    presetId,
    isNew,
    openingPrompt: input.openingPrompt,
    skills: input.skills,
    agents: input.agents,
    expectedVersion: input.expectedVersion,
    createdBy: input.userId,
  });
  if (outcome.kind === "version-changed") throw new PresetVersionChangedError();
  return { presetId: outcome.presetId, version: outcome.version };
}
