/**
 * `getPresetUsage` -- read preset usage count (F115 / uc-8-4 UC-26 / I-38).
 *
 * ⚠ `usageCount` always equals the **actual instance count**, never estimated from recipient count -- this function
 *   performs no calculation itself, passing `chatPresets.listPresetInstances` results to `presetUsageCount()` in
 *   `domain/chat/preset-usage.ts` (the sole place computing it across the repo, same discipline as F110 `agentPanelCounts()`).
 *
 * ## Visibility check
 *
 * Contract `getPresetUsage.pre` says "pass UC-0", but UC-0 (`resolveVisibility`) is keyed by **thread**, whereas a
 * preset is not a thread and has no `threadId`. As a pragmatic fallback, we check "is the caller a member of this
 * project" (unlike authoring/dispatching presets, which requires facilitator, reading usage is open to any project role
 * since the contract does not restrict it to facilitators).
 * ⚠ This is a concrete resolution of an ambiguity in the contract wording, not a separate visibility system.
 */
import type { OrgId } from "../../domain/org-id";
import { presetUsageCount } from "../../domain/chat/preset-usage";
import type { IdentityRepository } from "../identity/ports";
import type { ChatPresetRepository } from "./ports";

export class PresetNotVisibleError extends Error {
  constructor() {
    super("preset_not_visible");
  }
}
export class PresetNotFoundError extends Error {
  constructor() {
    super("preset_not_found");
  }
}

export interface GetPresetUsageDeps {
  readonly repo: IdentityRepository;
  readonly chatPresets: ChatPresetRepository;
}

export interface GetPresetUsageInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly presetId: string;
}

export interface GetPresetUsageResult {
  readonly usageCount: number;
}

export async function getPresetUsage(
  deps: GetPresetUsageDeps,
  input: GetPresetUsageInput,
): Promise<GetPresetUsageResult> {
  const preset = await deps.chatPresets.findPreset(input.orgId, input.presetId);
  if (preset === null) throw new PresetNotFoundError();

  const membership = await deps.repo.findProjectMembership(input.userId, input.projectId, input.orgId);
  if (membership === null) throw new PresetNotVisibleError();

  const instances = await deps.chatPresets.listPresetInstances(input.orgId, input.presetId);
  return { usageCount: presetUsageCount(instances) };
}
