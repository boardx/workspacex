/**
 * Project Hub B3-T5 (#4499) -- Repository port for non-workshop container (only `general` since #4615) member tables.
 *
 * ⚠ **Intentionally NOT another set of methods on `ProjectMembershipRepository` (F125)**: that port
 *   writes `project_memberships` (four workshop roles + host + group), whereas this one writes
 *   `general_project_members` (two tiers, no host, no group, dispatched by `projects.kind`). Different
 *   shapes, tables, and rules -- mixing them into one interface would couple unrelated assertions
 *   (same rationale as `member-ports.ts` header for F117/F124).
 *
 * ## Roster reads return `Guarded<T>`
 *
 * Disclosure is unlocked by the use case using the decision from `decideNonWorkshopMemberAccess()`
 * (`discloseDecided`). Standing info needed for the decision ("what tier is the caller on / does
 * the roster have an owner") goes through `findStanding` -- it returns **identity data** (same
 * nature as `IdentityRepository.findProjectMembership`), not roster content, so it is not guarded;
 * the roster itself (who is in it, their names) is the content.
 *
 * ## `upsert` rather than separate `add` + `change` methods
 *
 * Contract `addNonWorkshopMember` header: one row per person, adding again = changing tier. There
 * is no separate change operation for the two tiers; splitting into two methods would only force
 * read-then-write in the use case. Archive check matches `pg-project-membership-repository.ts`:
 * INSERT/UPDATE hitting F124 RESTRICTIVE policy throws 42501 => `archived`; DELETE's policy uses
 * `USING` and silently filters, so the use case reads `findContainer().status` before remove.
 */
import type { OrgId } from "../../domain/org-id";
import type { ProjectKind } from "../../domain/project/create-project-rules";
import type { NonWorkshopMemberRole } from "../../domain/project/non-workshop-member-access";
import type { Guarded } from "../security/permission-filter";

export type { NonWorkshopMemberRole };

/** This port only applies to these container kinds; `workshop` is blocked with 400 at the use-case layer (contract `listNonWorkshopMembers` header). */
export type NonWorkshopKind = Exclude<ProjectKind, "workshop">;

export interface NonWorkshopContainer {
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  readonly aidt?: boolean;
}

/** Identical in name and shape to contract `NonWorkshopMemberEntry`. */
export interface NonWorkshopMemberRow {
  readonly userId: string;
  readonly displayName: string;
  readonly role: NonWorkshopMemberRole;
  readonly aidtAdmin?: boolean;
}

export interface NonWorkshopStanding {
  readonly aidtAdmin?: boolean;
  /** Caller's tier on the roster; `null` = not on the roster. */
  readonly memberRole: NonWorkshopMemberRole | null;
  /** Whether the roster already has at least one owner. */
  readonly containerHasOwner: boolean;
}

export type UpsertNonWorkshopMemberOutcome =
  | { readonly kind: "written"; readonly role: NonWorkshopMemberRole }
  /** Container (or its subtype row) does not exist -- FK violation 23503. Use case maps to NO_PROJECT_ROLE. */
  | { readonly kind: "not-found" }
  /** Rejected by F124 archive-freeze policy (42501). */
  | { readonly kind: "archived" }
  | { readonly kind: "last-owner" | "forbidden" };

export type RemoveNonWorkshopMemberOutcome = "removed" | "absent" | "last-owner" | "forbidden";

export interface NonWorkshopMemberRepository {
  /** `null` = container does not exist (or not in this org). Returns `kind` so the use case can reject workshop => 400. */
  findContainer(orgId: OrgId, projectId: string): Promise<NonWorkshopContainer | null>;
  findStanding(orgId: OrgId, projectId: string, kind: NonWorkshopKind, userId: string): Promise<NonWorkshopStanding>;
  /** Owners first, then by userId; `displayName` LEFT JOINs `credentials`, falling back to userId if missing. */
  listMembers(orgId: OrgId, projectId: string, kind: NonWorkshopKind): Promise<Guarded<readonly NonWorkshopMemberRow[]>>;
  upsertMember(cmd: {
    readonly actorId: string;
    readonly aidtAdmin?: boolean;
    readonly orgId: OrgId;
    readonly projectId: string;
    readonly kind: NonWorkshopKind;
    readonly userId: string;
    readonly role: NonWorkshopMemberRole;
  }): Promise<UpsertNonWorkshopMemberOutcome>;
  removeMember(cmd: {
    readonly actorId: string;
    readonly aidt: boolean;
    readonly orgId: OrgId;
    readonly projectId: string;
    readonly kind: NonWorkshopKind;
    readonly userId: string;
  }): Promise<RemoveNonWorkshopMemberOutcome>;
}

export const NON_WORKSHOP_MEMBER_REPOSITORY = Symbol("NonWorkshopMemberRepository");
