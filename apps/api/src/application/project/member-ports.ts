/**
 * Repository ports for F125 UC-P9 `addProjectMember` / `changeProjectRole` / `removeProjectMember`.
 *
 * ⚠ **Deliberately NOT another method on `ProjectRepository` (F117) or `ProjectArchiveRepository`
 * (F124)**: same rationale as the port splits in F119/F122/F123/F124 (see comments in `ports.ts`)
 * -- this file writes `project_memberships`, not `projects`, so each port keeps its own
 * `lint-permission-paths` exemptions rather than coupling unrelated assertions in one file.
 *
 * ## `addMember` is INSERT, `changeRole` is UPDATE -- per the contract
 *
 * `packages/contracts/src/project.ts` `changeProjectRole` header verbatim: "one person has
 * **exactly one** role per project (primary key `(userId, projectId)`), so this is 'change',
 * not 'add'". The two methods therefore cannot be merged into an upsert: doing so would conflate
 * "person was never a member" with "person is already a member, just changing role" in the same
 * SQL statement, whereas the contract defines them as distinct operations (different HTTP methods
 * and failure surfaces).
 *
 * ## PROJECT_ARCHIVED detection differs across the three methods -- by design
 *
 * `pg-project-archive-repository.ts` establishes that "freeze is not re-checked in the repository;
 * that is the job of the RESTRICTIVE policy in migration `20260801120000_f124_*.sql`". That rule
 * assumes "policy rejection throws a catchable exception" -- true for INSERT/UPDATE (the freeze
 * policy is on `WITH CHECK`, so Postgres throws `42501`), but **false** for DELETE: F124's freeze
 * policy on DELETE uses `USING`, which only **filters rows to delete**, silently returning
 * "0 rows deleted" with no exception (`tests/project/archive-readonly-and-readable.test.ts`
 * asserts `rowCount === 0` for `groups` DELETE, not `rejects.toThrow`).
 * => `addMember`/`changeRole` let writes hit the policy and translate the exception to `archived`;
 *    `removeMember` must explicitly read container status before DELETE, otherwise "archived" and
 *    "user is not a member" look identical in DELETE's return value.
 */
import type { OrgId } from "../../domain/org-id";
import type { ProjectRole } from "../../domain/identity/roles";
import type { ProjectKind } from "../../domain/project/create-project-rules";

export interface ProjectMembershipSnapshot {
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
  readonly groupId: string | null;
}

export interface AddMemberCommand {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
  readonly groupId: string | null;
}

export type AddMemberOutcome =
  | { readonly kind: "added"; readonly row: ProjectMembershipSnapshot }
  /** Container does not exist (FK violation, `23503`). Follows `archiveProject` precedent: do not leak existence. */
  | { readonly kind: "not-found" }
  /** Container is archived (`42501`/`row-level security` -- see file header). */
  | { readonly kind: "archived" }
  /**
   * Primary key conflict (`23505`): this person already has a row in this project.
   * ⚠ Contract `addProjectMember.err` names no code for this case -- see
   * `ProjectMemberAlreadyExistsError` header in `application/project/errors.ts`, handled the same
   * way as `KNOWN_CONTRACT_GAPS.P7` (U-2⑵ "intentionally unnamed failure code").
   */
  | { readonly kind: "already-member" };

export interface ChangeRoleCommand {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
}

export type ChangeRoleOutcome =
  | { readonly kind: "changed"; readonly row: ProjectMembershipSnapshot }
  /** Container does not exist, or this person has no membership row in it -- indistinguishable, same rationale as above. */
  | { readonly kind: "not-found" }
  | { readonly kind: "archived" };

export interface RemoveMemberCommand {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
}

export type RemoveMemberOutcome =
  | { readonly kind: "removed" }
  | { readonly kind: "not-found" }
  | { readonly kind: "archived" };

export interface ProjectMembershipRepository {
  addMember(cmd: AddMemberCommand): Promise<AddMemberOutcome>;
  changeRole(cmd: ChangeRoleCommand): Promise<ChangeRoleOutcome>;
  removeMember(cmd: RemoveMemberCommand): Promise<RemoveMemberOutcome>;
}

export const PROJECT_MEMBERSHIP_REPOSITORY = Symbol("ProjectMembershipRepository");

/* ═══════════════ inviteToken identity resolution (Q-4① Ruling B: "difference is only identity source") ═══════════════ */

/**
 * When `addProjectMember.in.subject.kind === "inviteToken"`, `ref` is a token, not a userId.
 * Exchanging the token for a userId + server-recorded grants is **this port's** job, not the
 * application use case joining tables directly.
 *
 * ## Why reuse F15's `invite_links` instead of designing a new project-level invite system
 *
 * UC-00.3 header states directly: "This UC does not redesign invite links; it references the
 * conclusions of UC-1.3/UC-1.2/UC-1.6." F15 (`invite_links` table + `consumeInviteLink` use case)
 * already implements "token -> server-recorded grants", and its header explicitly leaves the next
 * step open: "this stops at exchanging a token for server-recorded grants... what gets created
 * with it belongs to the next feature." F125 is that "next feature".
 *
 * ⚠ However, this resolver does **not** call `consumeInviteLink` directly (which would introduce
 *   a runtime dependency from the `project` bundle into the `auth` bundle's application layer,
 *   with no precedent in this repo). Instead it reads `invite_links` directly and requires
 *   `used_by IS NOT NULL` -- meaning the token was **already** consumed by 01-auth's existing
 *   consume path, and `used_by` is the consumer's identity. Thus F125 does not duplicate consume
 *   validation (expiry/revocation/single-use remain solely in F15's `consume()`); it simply
 *   wires those settled grants into this bundle's shared "add member" use case afterward.
 */
export interface ResolvedInviteGrant {
  readonly userId: string;
  readonly projectId: string;
  readonly projectRole: ProjectRole;
  readonly groupId: string | null;
}

export interface MemberSubjectResolver {
  /** Returns `null` if the token does not exist or has not been consumed yet (`used_by IS NULL`). */
  resolveInviteToken(orgId: OrgId, token: string): Promise<ResolvedInviteGrant | null>;
}

export const MEMBER_SUBJECT_RESOLVER = Symbol("MemberSubjectResolver");

/* ═══════════════ Member list read side (#609 `listProjectMembers`) ═══════════════ */

/**
 * A single member entry in the list. Four fields match contract `project.ProjectMemberEntry`
 * verbatim; `displayName` comes from a server-side JOIN on `credentials.display_name` (see
 * contract operation header: F125 "do not persist display alias" forbids writing the alias into
 * `project_memberships`, not returning it in responses).
 */
export interface ProjectMemberRosterEntry {
  readonly userId: string;
  readonly displayName: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
}

/**
 * Read port for `listProjectMembers`.
 *
 * ## Why **two methods** instead of one "query the member list" method
 *
 * #609 ruled "**`kind='workshop'` only**". Putting the kind check inside the repository's SQL
 * (`... JOIN projects p ON p.kind = 'workshop'`) makes that narrowing **visible only against a
 * real database**: the use case layer can't see it and unit counter-proof tests can't pin it --
 * hiding a decided narrowing in a SQL predicate makes it nonexistent at the application layer.
 *
 * => Read container kind separately (`findProjectKind`), and **let the use case decide whether
 *    to query members**; for non-workshop kinds `listWorkshopMembers` is **never called**, which
 *    `tests/project/list-project-members.test.ts` asserts directly.
 *
 * ## Why separate from the write port `ProjectMembershipRepository`
 *
 * Same table, same Pg implementation class (see `pg-project-membership-repository.ts`), but
 * different **dependency direction**: `listProjectMembers` is read-only and shouldn't gain
 * `addMember`/`removeMember` write methods just by injecting a port (what a use case can call
 * is what it can do). A narrow port also lets tests stub only two methods instead of three
 * write methods just to test a read path.
 */
export interface ProjectMemberRosterRepository {
  /** Returns `null` if the container does not exist (or is not visible in this tenant). */
  findProjectKind(orgId: OrgId, projectId: string): Promise<ProjectKind | null>;
  /** ⚠ Call only after confirming `kind === "workshop"`; see interface header. */
  listWorkshopMembers(orgId: OrgId, projectId: string): Promise<readonly ProjectMemberRosterEntry[]>;
}

export const PROJECT_MEMBER_ROSTER_REPOSITORY = Symbol("ProjectMemberRosterRepository");
