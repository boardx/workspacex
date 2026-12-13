/**
 * `InviteLinkRepository` / `ParticipantRosterRepository` -- persistence ports for F15 (UC-1.3).
 *
 * ## Why "issue" is a single method instead of "find then insert"
 *
 * The contract requires idempotency: "same `(projectId, kind, groupId, identity, validity)` returns the **same** active link".
 * Splitting into `find` + `create` invites check-then-insert, where two facilitators clicking [Generate Link] concurrently
 * both see "none" and both insert -- leaving two live links simultaneously, so revoking one leaves the other active with no error.
 * => Idempotency is a **single-write** property delegated to the database partial unique index (migration 0025).
 *
 * ## Why "redeem" is a single method instead of "read then mark"
 *
 * I-11: a one-time link is invalidated upon use, and `usedBy` records the redeemer. Reading "not yet used" and then
 * marking it used lets two concurrent redeemers both succeed and enter, with `used_by` overwritten by the second.
 * The affected row count of a conditional UPDATE (`WHERE used_at IS NULL`) is the only proof of "exactly once".
 *
 * ## Why revoke uses a `linkId: null` branch instead of two methods
 *
 * Contract `revokeInviteLink.in` is `{ projectId, linkId: string | null }`, explicitly "one operation, two semantics".
 * Splitting into two methods would let the return shapes of `[Reset All]` and single-link revoke diverge, whereas
 * `out.onsiteSessions` ("N participants already onsite will not be kicked") must report the exact same count in both cases.
 */
import type {
  InviteLinkKind,
  InviteLinkValidity,
  ProjectRoleValue,
} from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";

/* ─────────────────────────── Issue ─────────────────────────── */

export interface IssueInviteLinkInput {
  readonly linkId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly actorId: string;
  readonly kind: InviteLinkKind;
  readonly groupId: string | null;
  /** Already mapped from the four-way identity choice via `projectRoleOf`; the repository does not remap (single mapping site). */
  readonly projectRole: ProjectRoleValue;
  readonly validity: InviteLinkValidity;
  readonly token: string;
  /** `null` = no invite code attached to this link (group link). */
  readonly inviteCode: string | null;
  /** Computed by `linkExpiresAt`; always `null` for `once` (enforced by a CHECK constraint in the migration). */
  readonly expiresAt: Date | null;
  readonly now: Date;
}

export interface IssuedInviteLink {
  readonly linkId: string;
  readonly token: string;
  readonly inviteCode: string | null;
  /**
   * Matched an existing live link; **no** new link was issued.
   *
   * ⚠ Unlike F10 replay, the token is **still returned** here: the contract's `out.token` is `z.string().min(1)` (non-empty).
   *   A facilitator reopening the panel wants to view that link's QR code again -- it was already displayed on their screen,
   *   and `pre` restricts callers to facilitators of this project. F10 omits the token because any admin there could otherwise
   *   extract another user's activation link via "re-invite"; the exposure surfaces differ.
   */
  readonly replayed: boolean;
}

/* ─────────────────────────── Redeem ─────────────────────────── */

export interface ConsumeInviteLinkInput {
  readonly token: string;
  /** Redeemer. Registered accounts and guest identities share the same actor ID space (domain.md `GuestIdentity`). */
  readonly principalId: string;
  readonly now: Date;
}

export interface InviteLinkGrant {
  readonly linkId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly groupId: string | null;
  /** **Server-recorded value**. `?r=` is a presentation-layer parameter and has no bearing on this. */
  readonly projectRole: ProjectRoleValue;
}

export type ConsumeInviteLinkResult =
  | { readonly ok: true; readonly grant: InviteLinkGrant; readonly consumedSingleUse: boolean }
  /**
   * ⚠ Keeps all four cases distinct: `not-found` / `revoked` / `expired` / `used`.
   *   **The distinction is for the facilitator's admin surface**; responses to participants are collapsed by the interface layer
   *   into "ask the facilitator to resend" (contract E1: do not leak whether the project/group exists).
   *   Collapsing them at this layer would permanently deprive the admin surface of that distinction.
   */
  | { readonly ok: false; readonly reason: "not-found" | "revoked" | "expired" | "used" };

/* ─────────────────────────── Revoke ─────────────────────────── */

export interface RevokeInviteLinksInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  /** `null` = `[Reset All]`. */
  readonly linkId: string | null;
  readonly now: Date;
}

export interface RevokeInviteLinksResult {
  /**
   * ⚠ **Includes only links actually revoked by this call**. Previously revoked links and links superseded during issuance
   *   (`superseded_at`) are excluded -- revoking the same link repeatedly returns the same result (contract "idempotent replay"),
   *   and superseding is issuance cleanup, not a facilitator action.
   */
  readonly revokedLinkIds: readonly string[];
}

/* ─────────────────────────── Read ─────────────────────────── */

/** A link on the admin surface. ⚠ Contains plaintext `token` => must leave the repository via `Guarded`. */
export interface InviteLinkRow {
  readonly linkId: string;
  readonly kind: InviteLinkKind;
  readonly groupId: string | null;
  readonly projectRole: ProjectRoleValue;
  readonly validity: InviteLinkValidity;
  readonly token: string;
  readonly inviteCode: string | null;
  readonly expiresAt: Date | null;
  readonly usedBy: string | null;
  readonly usedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly supersededAt: Date | null;
}

export interface InviteLinkRepository {
  /** Idempotent issuance. Hitting a live slot => `replayed: true` and **no** new row is created. */
  issue(input: IssueInviteLinkInput): Promise<IssuedInviteLink>;
  /** Single transaction: locate token -> switch tenant -> conditional UPDATE recording redeemer -> return server-recorded grant. */
  consume(input: ConsumeInviteLinkInput): Promise<ConsumeInviteLinkResult>;
  /** Single-link revoke / `[Reset All]`. */
  revoke(input: RevokeInviteLinksInput): Promise<RevokeInviteLinksResult>;
  /** Admin list. Contains plaintext tokens and redeemers => `Guarded`. */
  list(orgId: OrgId, projectId: string): Promise<Guarded<readonly InviteLinkRow[]>>;
}

export const INVITE_LINK_REPOSITORY = Symbol("InviteLinkRepository");

/* ─────────────────────── Roster ─────────────────────── */

export interface UpsertParticipantInput {
  readonly participantId: string;
  readonly contactKind: "email" | "phone";
  /** Normalized (lowercased email / separators stripped from phone). */
  readonly contact: string;
  readonly masked: string;
  readonly projectRole: ProjectRoleValue;
  readonly groupId: string | null;
}

export interface ParticipantRow {
  readonly participantId: string;
  readonly masked: string;
  readonly projectRole: ProjectRoleValue;
  readonly groupId: string | null;
  readonly confirmState: "invited" | "confirmed";
  readonly lastSentAt: Date | null;
}

export interface UpsertRosterResult {
  readonly created: readonly ParticipantRow[];
  /** **Raw input values** already in the roster and not newly created in this call (contract `out.deduped`). */
  readonly deduped: readonly string[];
}

export interface ParticipantRosterRepository {
  /**
   * Batch-persist roster entries. **Partial success is a first-class return shape**: malformed entries are filtered out
   * by the use-case layer, and existing entries go into `deduped`, without failing the whole batch (contract E3).
   */
  upsert(
    orgId: OrgId,
    projectId: string,
    actorId: string,
    rows: readonly UpsertParticipantInput[],
  ): Promise<UpsertRosterResult>;
  /** Contains masked contact info => `Guarded`. */
  list(orgId: OrgId, projectId: string): Promise<Guarded<readonly ParticipantRow[]>>;
  /** `[Batch Send Invites]` / `[Resend]` updates `last_sent_at`. Returns the IDs actually updated. */
  markSent(
    orgId: OrgId,
    projectId: string,
    participantIds: readonly string[],
    now: Date,
  ): Promise<readonly string[]>;
}

export const PARTICIPANT_ROSTER_REPOSITORY = Symbol("ParticipantRosterRepository");
