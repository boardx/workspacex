/**
 * `startPresetInstance` -- Start a preset instance (F115, uc-8-4 UC-25).
 *
 * ⚠ Opens ready with opening prompt, agents, and skills, **requiring zero configuration** --
 *   implemented as: the instance's thread directly inherits the preset's current version's
 *   `openingPrompt` / `agents` / `skills`; the caller neither needs (nor has input fields) to pass
 *   them again (contract `startPresetInstance.in` has only `presetId`).
 *
 * ## "Preset != instance visibility" implemented as two independent paths (I-39)
 *
 * 1. Visibility of the preset itself -- "who can see and start this preset" -- is decided by
 *    `isActorDispatchTarget`, which only asks "is this person in the dispatch targets?".
 * 2. Visibility of the instance (the generated chat thread) -- a completely separate path:
 *    `createPresetInstance` creates a **regular `chat_threads`** row with
 *    `visibilityScope: "private"`, read via F108's existing `resolveVisibility`/`decideThreadRead`
 *    (`private` branch: `actor.userId === thread.createdBy`).
 *    This file does **not** write a separate check for "who can view this instance" -- that is
 *    the core invariant of this feature: changing one must not affect the other, so they are two
 *    completely disjoint code paths.
 *
 * ## Idempotency (the other half of I-38)
 *
 * Clicking "Start" repeatedly by the same person returns the **same** `instanceId`/`threadId`
 * without creating a second instance -- otherwise `getPresetUsage` counts would be inflated by
 * repeated clicks. We check `findInstanceForActor` first and return on hit; the repository also
 * has `UNIQUE (preset_id, started_by)` to guard against concurrent clicks.
 */
import type { OrgId } from "../../domain/org-id";
import type { NewThreadInput } from "./ports";
import type { ChatPresetRepository } from "./ports";
import type { IdFactory } from "../artifact/ports";

export class NotDispatchedToActorError extends Error {
  constructor() {
    super("not_dispatched_to_actor");
  }
}
export class PresetNotFoundError extends Error {
  constructor() {
    super("preset_not_found");
  }
}

export interface StartPresetInstanceDeps {
  readonly chatPresets: ChatPresetRepository;
  readonly threadIds: IdFactory;
}

export interface StartPresetInstanceInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly presetId: string;
}

export interface StartPresetInstanceResult {
  readonly threadId: string;
  readonly instanceId: string;
}

export async function startPresetInstance(
  deps: StartPresetInstanceDeps,
  input: StartPresetInstanceInput,
): Promise<StartPresetInstanceResult> {
  const preset = await deps.chatPresets.findPreset(input.orgId, input.presetId);
  if (preset === null) throw new PresetNotFoundError();

  const existing = await deps.chatPresets.findInstanceForActor(input.orgId, input.presetId, input.userId);
  if (existing !== null) return existing;

  const isTarget = await deps.chatPresets.isActorDispatchTarget(
    input.orgId,
    input.presetId,
    input.projectId,
    input.userId,
  );
  if (!isTarget) throw new NotDispatchedToActorError();

  const newThread: NewThreadInput = {
    orgId: input.orgId,
    threadId: deps.threadIds.next("thr"),
    projectId: preset.projectId,
    groupId: null,
    // The title is the preset's opening prompt (see below), not "unnamed" -- auto-naming must not overwrite it.
    titleSource: "user",
    // Opening prompt goes into the title slot -- contract `Thread`/`ThreadCard` has no dedicated opening-prompt field,
    // and the first message in the stream is the real home of `openingPrompt` (uc-8-4 UC-25 output has only
    // threadId/instanceId); using it as the title makes the thread list immediately show which preset started it.
    title: preset.openingPrompt.slice(0, 200),
    // Each person's start creates their **own private** chat instance (uc-8-4 R7) -- I-39 visibility
    // therefore directly reuses F108's `private` branch (creator only) without a separate check; see file header.
    visibilityScope: "private",
    createdBy: input.userId,
  };

  return deps.chatPresets.createPresetInstance(input.orgId, input.presetId, input.userId, newThread);
}
