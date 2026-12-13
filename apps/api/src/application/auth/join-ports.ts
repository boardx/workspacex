/**
 * `JoinRepository` -- Persistence port for F12 (UC-1.2).
 *
 * ## Why "join" is one method instead of three ("check token + check roster + create identity")
 *
 * I-19 requires checking "valid token ∧ phone in this session's roster" together, and `usecases.md`
 * states verbatim: "partial success: **forbidden** -- creating identity + granting project role +
 * recording attendance must be in one transaction". Splitting into three methods forces callers
 * into "check, check, write", which is the exact pitfall warned against in `pg-invite-link-repository.ts`:
 * a gap opens between checks where two concurrent callers both see "not yet taken".
 * ⇒ Check + write is **one method in one transaction**, leaving no gap.
 *
 * ## Why `groupId` is in the output rather than the input
 *
 * I-20: The landed `groupId` **always comes from the roster entry's `groupId`**, regardless of the
 * link's group number. The caller (`join-by-group-link.ts`) neither needs nor is allowed to choose
 * the landing group -- the repository's roster row decides, and the output is the conclusion.
 *
 * ## Why there is **no** "existing org member skips login" branch here
 *
 * `usecases.md` describes it in the same use case, but its credential source (`existingSessionId`)
 * points to phase-00's `SessionTokenStore` -- a **different store** (sessions live in Redis/session
 * tables, see `login.ts`), not a second table this transaction can open atomically. Putting it in
 * the same method would create fake atomicity across Postgres and another store.
 * ⇒ This iteration delivers only the guest (token + roster) branch; the skip-login branch is
 *   tracked as a known gap in `join-by-group-link.ts`'s header.
 */
import type { ProjectRoleValue } from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";

export interface JoinByGroupLinkAttempt {
  readonly token: string;
  /** Normalized (using the same `normalizePhone` as `upsertParticipantRoster`). */
  readonly phone: string;
  /** Used by the repository if a new identity must be created; **ignored** if an existing identity matches (returns existing id). */
  readonly candidateGuestIdentityId: string;
  readonly now: Date;
}

export interface JoinGrant {
  readonly guestIdentityId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly groupId: string;
  readonly projectRole: ProjectRoleValue;
  readonly alias: string;
  /** `true` = opened another group's link; landed group differs from the link's group (AC3). */
  readonly redirectedFromLinkGroup: boolean;
  /** `true` = matched an existing `GuestIdentity`, no new identity created (idempotent replay, verbatim I-19). */
  readonly reusedIdentity: boolean;
}

export type JoinByGroupLinkOutcome =
  | { readonly ok: true; readonly grant: JoinGrant }
  /**
   * ⚠ Four distinct cases are kept separate for the same reason as `ConsumeInviteLinkResult`:
   *   the interface layer collapses participant-facing responses into "ask the facilitator to resend" (contract E1),
   *   but the repository does not -- collapsing too early hides the distinction from admin views and logs.
   */
  | {
      readonly ok: false;
      readonly reason: "not-found" | "revoked" | "expired" | "used" | "phone-not-on-roster";
    };

/* ─────────────────────── F13 Edge Case (3): Reopen link after disconnect / device switch ─────────────────────── */

export interface ResumeLiveSessionAttempt {
  readonly token: string;
  /** Normalized (same `normalizePhone` as `joinByGroupLink`). */
  readonly phone: string;
  readonly deviceId: string;
  readonly now: Date;
}

export interface ResumedLiveSession {
  readonly guestIdentityId: string;
  readonly groupId: string;
  /** Previous `device_id` that was taken over; `null` = no takeover (same device reconnect or no prior device recorded). */
  readonly takeoverOf: string | null;
}

export type ResumeLiveSessionOutcome =
  | { readonly ok: true; readonly resumed: ResumedLiveSession }
  | {
      readonly ok: false;
      /** `no-active-session`: roster entry exists and link is valid, but the participant has never joined before --
       *  this is not a "reopen" case and should take the initial `JoinByGroupLink` path. */
      readonly reason: "not-found" | "revoked" | "expired" | "used" | "phone-not-on-roster" | "no-active-session";
    };

export interface JoinRepository {
  joinByGroupLink(input: JoinByGroupLinkAttempt): Promise<JoinByGroupLinkOutcome>;
  /** F13: Reopen after disconnect/device switch -- updates only `device_id` on the existing `live_sessions` row without creating a new row or changing group/segment. */
  resumeLiveSession(input: ResumeLiveSessionAttempt): Promise<ResumeLiveSessionOutcome>;
}

export const JOIN_REPOSITORY = Symbol("JoinRepository");
