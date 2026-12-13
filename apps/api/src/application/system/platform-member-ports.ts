/**
 * `PlatformMemberRepository` -- the sole read port for the platform-level member roster (member-role-management delta).
 *
 * ## Why there is no "write" method
 *
 * Platform-level role changes persist via `OrgMemberRepository.changeRole` (`auth/org-member-ports.ts`) --
 * the same method and "last admin" check as the org level. This port only answers one additional
 * question: "is this `orgId` a formal organization manageable by the platform" (`isManagedOrg`);
 * local and platform orgs return false here, and callers fold that into `MEMBER_NOT_FOUND` (avoiding
 * leaking the existence of local orgs; see contract header).
 *
 * ## How the roster is read: only via existing disclosure surfaces, opening no new ones
 *
 * A platform-wide roster is inherently cross-tenant, while `org_memberships`/`organizations` use FORCE RLS.
 * The implementation **does not** create a new SECURITY DEFINER function returning full tables (which
 * would give anything running SQL over `app_rw` a full-table read path; see the three lessons in
 * `20260902012105_error_logs_admin_read_grant.sql`), and instead composes three **already existing** reads:
 *   ① `credentials` (non-tenant table, already readable by `app_rw`) -> all accounts;
 *   ② `kernel_user_org_ids(user_id)` (0010, once per user, returns only id and role) -> each user's orgs;
 *   ③ `withTenant(orgId)` to read that org's name/kind and membership row (`team_id` / `joined_at`).
 * None of these is a new exposure surface introduced by this delta. The cost is extra queries per
 * user/org -- this is an ops roster, not a hot path.
 */
import type { OrgRoleValue } from "../../domain/auth/org-role-change";
import type { OrgId } from "../../domain/org-id";

export interface PlatformMembershipListRow {
  readonly orgId: string;
  readonly orgName: string;
  readonly orgRole: OrgRoleValue;
  readonly teamId: string | null;
  readonly joinedAt: string;
}

export interface PlatformMemberListRow {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly createdAt: string;
  /** Contains only memberships with `kind = "organization"` -- local and platform orgs are already filtered out at this layer. */
  readonly memberships: readonly PlatformMembershipListRow[];
}

export interface PlatformMemberRepository {
  listAll(): Promise<readonly PlatformMemberListRow[]>;
  /** `organizations.kind === "organization"` and the row exists. Local org / platform org / nonexistent ⇒ false. */
  isManagedOrg(orgId: OrgId): Promise<boolean>;
}

export const PLATFORM_MEMBER_REPOSITORY = Symbol("PlatformMemberRepository");
