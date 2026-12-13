/**
 * `LiveSession` (F16 / UC-1.3 R7) -- live workshop session, anchor for revocation semantics.
 * Innermost layer, pure functions.
 *
 * ## The three invariants answered here: I-12 / I-13 / I-14
 *
 * - I-12 ("within <= 5s after revocation, new access is denied") -- NOT in this file.
 *   Consumption (`consume-invite-link.ts` -> `invite_links.revoked_at`) and revocation write
 *   the same record in a single source of truth with zero propagation delay: the next consume
 *   immediately sees the revoked state. 5s is an upper-bound SLA reserved for external caches/
 *   read replicas (`domain.md [TBD G]`), not a grace period (`revoke-5s-new-access-denied.test.ts`).
 *
 * - I-13 ("a LiveSession existing at revocation keeps succeeding on writes until
 *   `survivesUntilStageId` ends; once that stage ends, the next request fails") -- single-link
 *   revocation semantics, handled by the second branch of `liveSessionWriteVerdict`.
 *
 * - I-14 ("[Reset All] and per-person removal take effect immediately without waiting for
 *   stage end") -- represented by `survivesUntilStageId === null && revokedAt !== null`.
 *
 * ## "Which stage is current" -- deliberately NOT answered here
 *
 * The agenda stage state machine belongs to 06-live-collaboration. Like `expireTemporaryAccess`
 * (F05), this bundle is a consumer of `StageEventSource`, not its definer: `liveSessionWriteVerdict`
 * only compares the caller-supplied `currentStageId` string without querying or caching it.
 */
import { randomBytes } from "node:crypto";
import type { PermissionDecision } from "../identity/permission-decision";

export function newLiveSessionId(): string {
  return `ls-${randomBytes(12).toString("hex")}`;
}

export interface LiveSessionState {
  readonly revokedAt: Date | null;
  /**
   * `null` has two meanings here, disambiguated by `revokedAt`:
   *   - `revokedAt === null` => not revoked; this field is unused
   *   - `revokedAt !== null` => revoked via [Reset All] / per-person removal; immediate (I-14)
   */
  readonly survivesUntilStageId: string | null;
  readonly endedAt: Date | null;
}

export type LiveSessionWriteDenialReason =
  /** Session already ended (immediate revocation, or explicitly closed after stage advanced). */
  | "session-ended"
  /** Single-link revocation survival window has passed: request stage differs from revocation stage. */
  | "stage-advanced-past-survival";

export type LiveSessionWriteVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: LiveSessionWriteDenialReason };

/**
 * Single decision point for whether this session may still perform writes (I-12 to I-14).
 *
 * ⚠ Order matters: check `endedAt` first (immediate revocation sets both columns together,
 *   see migration `live_sessions_revoke_shape`), then `revokedAt`, then compare stage IDs.
 *   Reordering wouldn't change `allowed` but would point `reason` to the wrong branch.
 */
export function liveSessionWriteVerdict(
  state: LiveSessionState,
  currentStageId: string | null,
): LiveSessionWriteVerdict {
  if (state.endedAt !== null) return { allowed: false, reason: "session-ended" };
  if (state.revokedAt === null) return { allowed: true };
  if (state.survivesUntilStageId === null) {
    // I-14: no survival stage; revocation takes effect immediately.
    return { allowed: false, reason: "session-ended" };
  }
  // I-13: still in the stage active at revocation => allowed; stage advanced => denied.
  if (currentStageId === state.survivesUntilStageId) return { allowed: true };
  return { allowed: false, reason: "stage-advanced-past-survival" };
}

/**
 * Check-in board attendance status: whether a roster entry has an active `LiveSession`.
 *
 * ⚠ Checks only `endedAt`, NOT `revokedAt`: the point of I-13 is that after single-link
 *   revocation and before the stage ends, the participant remains present on the board.
 */
export function attendanceOf(session: { readonly endedAt: Date | null } | undefined): "present" | "absent" {
  return session !== undefined && session.endedAt === null ? "present" : "absent";
}

/**
 * Who can view the "Groups & Check-in" board -- differs from `canManageInviteLinks`.
 *
 * `usecases.md` `GetCheckinBoard.pre`: facilitator sees all, group lead sees own group,
 * observer sees redacted aggregates — all project roles may view; only non-members are denied.
 */
export function canViewCheckinBoard(projectRole: string | null): boolean {
  return projectRole !== null;
}

/**
 * Authorization decision for the "Groups & Check-in" board — `authorize` cannot express it
 * (same reason as `decideInviteLinkManagement`: no `acl_bindings` rows).
 *
 * ⚠ Only difference from `decideInviteLinkManagement` is `canViewCheckinBoard`: blocks only
 *   non-members, not specific roles. Per-role clipping (group lead own group, observer redacted)
 *   is handled as a projection in `get-checkin-board.ts`.
 */
export function decideCheckinBoardAccess(input: {
  readonly decisionId: string;
  readonly orgRole: string | null;
  readonly teamId: string | null;
  readonly projectRole: string | null;
  readonly groupId: string | null;
}): PermissionDecision {
  const orgPassed = input.orgRole !== null;
  const projectPassed = canViewCheckinBoard(input.projectRole);
  const allowed = orgPassed && projectPassed;
  return {
    allowed,
    orgLayer: {
      role: input.orgRole as PermissionDecision["orgLayer"]["role"],
      teamId: input.teamId,
      passed: orgPassed,
    },
    projectLayer: {
      role: input.projectRole as NonNullable<PermissionDecision["projectLayer"]>["role"],
      groupId: input.groupId,
      passed: projectPassed,
    },
    scopeLayer: { scope: "org-wide" as const, passed: allowed },
    reasonCode: allowed
      ? null
      : !orgPassed
        ? "NO_ORG_MEMBERSHIP"
        : "NO_PROJECT_ROLE",
    decisionId: input.decisionId,
  };
}
