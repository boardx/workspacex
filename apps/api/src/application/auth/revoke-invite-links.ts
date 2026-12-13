/**
 * `RevokeInviteLink` / `ResetAllInviteLinks` (F15 + F16 / UC-1.3) -- **one use case, two semantics**.
 *
 * Omitting `linkId` (`null`) = `[Reset All]`. The contract `in` has this exact shape and states this verbatim.
 *
 * ## Real values for `onsiteSessions` and `survivesUntilStageId`: F16 lands here
 *
 * In F15 these two fields were always `0` / `null` with an explicit note that the `LiveSession`
 * table did not exist yet. F16 wires `LiveSessionRepository` (migration `live_sessions`), splitting
 * the two semantics into two methods:
 *
 *   · **Single revoke** (`linkId` non-null) → `markSurvivesUntilStage` (I-13):
 *     onsite sessions under that link are marked "survive until `currentStageId` ends", **not kicked immediately**.
 *   · **[Reset All]** (`linkId` null) → `markImmediateEnd` (I-14):
 *     all onsite sessions in this project end **immediately** -- "emergency measure, does not wait for stage end".
 *
 * `deps.liveSessions` remains **optional**: when omitted, F15 behavior (`0`/`null`) is preserved
 * so F15's test (`invite-links-model.test.ts`) does not have to alter its assertions.
 *
 * ⚠ "Remove individual participant" (listed alongside `[Reset All]` in `usecases.md` as the second
 *   immediate-effect mechanism) is **not in the current contract surface** -- `revokeInviteLink.in`
 *   only has `{ projectId, linkId? }`, with no third "remove by participant id" parameter or
 *   separate operation. Implemented strictly to the **signed-off contract shape** without inventing
 *   an extra branch; individual removal waits for a contract addition, documented here so the next
 *   person does not have to guess from the gap.
 *
 * ⚠ I-12 (new access rejected within ≤5s after revoke) still does not live here -- it is a
 *   property of the `consume-invite-link.ts` redemption path (see `domain/auth/live-session.ts` header).
 */
import type { OrgId } from "../../domain/org-id";
import { assertCanManageInviteLinks, type InviteLinkActor } from "./invite-link-authz";
import type { InviteLinkRepository } from "./invite-link-ports";
import type { LiveSessionRepository } from "./live-session-ports";

export interface RevokeInviteLinksDeps {
  readonly repo: InviteLinkRepository;
  /** F16. When omitted, preserves F15 behavior: `onsiteSessions` is always 0 and `survivesUntilStageId` is always null. */
  readonly liveSessions?: LiveSessionRepository;
  readonly now?: () => Date;
}

export interface RevokeInviteLinksUseCaseInput extends InviteLinkActor {
  readonly orgId: OrgId;
  readonly projectId: string;
  /** null = `[Reset All]`. */
  readonly linkId: string | null;
  /**
   * Agenda stage id at revocation time (anchor for I-13). Pass `null` or omit before 06-onsite-collab
   * is wired -- single revoke still revokes the token itself (I-15), just without a "survive until
   * stage" target.
   */
  readonly currentStageId?: string | null;
}

export interface RevokeInviteLinksOutput {
  readonly revokedLinkIds: readonly string[];
  readonly onsiteSessions: number;
  readonly survivesUntilStageId: string | null;
}

export async function revokeInviteLinks(
  deps: RevokeInviteLinksDeps,
  input: RevokeInviteLinksUseCaseInput,
): Promise<RevokeInviteLinksOutput> {
  assertCanManageInviteLinks(input);

  const now = (deps.now ?? (() => new Date()))();
  const result = await deps.repo.revoke({
    orgId: input.orgId,
    projectId: input.projectId,
    linkId: input.linkId,
    now,
  });

  /**
   * ⚠ Revoking a non-existent or already-revoked link is **not an error**: the contract states
   * "idempotent replay: revoking the same link again returns the same result". An empty array is
   * that result. Throwing `INVITE_NOT_FOUND` would show a red error banner on a second [Revoke]
   * click even though the first already succeeded.
   *
   * ⚠ The same principle extends to onsite sessions: when this call **revoked no links** (empty
   *   array), do not mark/end any onsite sessions -- otherwise repeated [Revoke] clicks would keep
   *   extending `currentStageId` for sessions already in grace period, or make [Reset All] replays
   *   pointlessly rewrite already-ended sessions.
   */
  if (deps.liveSessions === undefined || result.revokedLinkIds.length === 0) {
    return { revokedLinkIds: result.revokedLinkIds, onsiteSessions: 0, survivesUntilStageId: null };
  }

  if (input.linkId === null) {
    const ended = await deps.liveSessions.markImmediateEnd({
      orgId: input.orgId,
      projectId: input.projectId,
      now,
    });
    return { revokedLinkIds: result.revokedLinkIds, onsiteSessions: ended.affected, survivesUntilStageId: null };
  }

  const survived = await deps.liveSessions.markSurvivesUntilStage({
    orgId: input.orgId,
    projectId: input.projectId,
    linkIds: result.revokedLinkIds,
    currentStageId: input.currentStageId ?? null,
    now,
  });
  return {
    revokedLinkIds: result.revokedLinkIds,
    onsiteSessions: survived.affected,
    survivesUntilStageId: survived.stageId,
  };
}
