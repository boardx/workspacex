/**
 * `OrgMemberRepository` -- sole persistence port for F11 `RemoveOrgMember` (O-29 ②).
 *
 * ## Why session revocation is **not** in this port
 *
 * I-8 requires all three of "revoke sessions, invalidate invites, release quota", but sessions live in Redis
 * (`SessionTokenStore`), outside DB transactions -- same situation as `completePasswordReset` (see `password-reset.ts`):
 * the DB side (invalidate invites + release quota by deleting the membership row) runs in one PostgreSQL transaction;
 * session revocation is **step 2** called immediately after by the use-case layer, rather than pretending they share a
 * transaction. If a failure occurs between the two steps, the DB has committed (member is removed) and retrying session
 * revocation is safe (`revokeAllForUser` does not double-count already-revoked sessions) -- eventual consistency is
 * acceptable for this step, whereas it is not acceptable inside the DB step (delete membership + revoke invites).
 *
 * ## Why there is no "former members" table
 *
 * I-8 only asserts three things: sessions revoked, pending invites marked `revoked`, and historical artifacts' `authorId`
 * unchanged. The third requires **writing nothing new** -- we do not delete `credentials` rows or touch artifacts/provenance;
 * "who authored an artifact" was never duplicated here, so nothing needs to be preserved here.
 * The "former member" badge in the UI is a **projection** (a user absent from `org_memberships` but present in `credentials`),
 * not a data shape this port needs to produce -- it has no contract field (`removeOrgMember.out` omits it), so it is left
 * to the UI layer rather than inventing a table here.
 */
import type { OrgId } from "../../domain/org-id";
import type { OrgRoleValue } from "../../domain/auth/org-role-change";

/**
 * Result of `changeRole` (member-role-management delta).
 * `not-found`: no membership row for `(orgId, userId)` -- caller maps to `MEMBER_NOT_FOUND`.
 * `last-admin`: rejected by `decideOrgRoleChange` -- caller maps to `LAST_ADMIN`.
 * `ok` with `changed = false`: idempotent replay (changing to the same role), not an error.
 */
export type ChangeOrgMemberRoleResult =
  | { readonly ok: true; readonly previousOrgRole: OrgRoleValue; readonly changed: boolean }
  | { readonly ok: false; readonly reason: "not-found" | "last-admin" };

export interface RemoveOrgMemberResult {
  /** `false` = the row did not exist (idempotent replay: already deleted by a prior call), not an error. */
  readonly removed: boolean;
  /** Count of unaccepted invites under this member transitioned to `revoked` (I-8: all `pending` invites become `revoked`). */
  readonly revokedInvites: number;
}

export interface OrgMemberRepository {
  /**
   * Single transaction: DELETE the `org_memberships` row (RETURNING checks whether a row was actually deleted) ->
   * if deleted, UPDATE `org_invites` with `status = 'pending'` for that user's email to `revoked`.
   *
   * ⚠ Both steps share one transaction: a mid-flight failure leaves both untouched, preventing a half-baked state
   *   where access is disabled yet a live invite link can bring the user right back.
   */
  remove(orgId: OrgId, userId: string): Promise<RemoveOrgMemberResult>;

  /**
   * Single transaction: lock the org's admin rows and the target row -> evaluate `decideOrgRoleChange` (domain) ->
   * UPDATE `org_memberships.org_role`.
   *
   * ⚠ Check and write must be in the same transaction with lock-before-count: if two admins demote each other
   *   concurrently and count outside the transaction, both see "another admin exists" and committing leaves the org
   *   with zero admins. Locking admin rows forces the second transaction to wait until the first commits, then count 1.
   * ⚠ Both org-level and platform-level routes call this single method -- one source of truth for the decision.
   */
  changeRole(orgId: OrgId, userId: string, nextRole: OrgRoleValue): Promise<ChangeOrgMemberRoleResult>;
}

export const ORG_MEMBER_REPOSITORY = Symbol("OrgMemberRepository");
