/**
 * Project Hub B2-S1 (#4425) -- Repository port for project resource associations.
 *
 * One port holds all four operations (read aggregate / ownership check / link / unlink) instead of
 * splitting into two: they all target the same link table `project_resource_links` and the same set
 * of resource tables, so splitting would only duplicate the ownership-check predicate.
 *
 * Reads return `Guarded<T>`: content (each resource's title/status) can only be revealed via
 * `discloseDecided()` after the use case obtains a decision from `authorize()` -- same shape as
 * `knowledge-graph/read-project-knowledge.ts`.
 */
import { project as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";

export const PROJECT_RESOURCE_REPOSITORY = Symbol("ProjectResourceRepository");

export type ProjectResourceKind = z.infer<typeof C.ProjectResourceKind>;
export type ProjectLinkableResourceKind = z.infer<typeof C.ProjectLinkableResourceKind>;

/** Same shape as contract `ProjectResourceItem`; `linkedAt` falls back to `created_at` for interviews created inside the project without a link row. */
export interface ProjectResourceRow {
  readonly kind: ProjectResourceKind;
  readonly id: string;
  readonly title: string;
  readonly ownerUserId: string;
  readonly status: string | null;
  readonly updatedAt: string;
  readonly linkedAt: string;
}

export type LinkResourceOutcome =
  | { readonly kind: "linked" }
  | { readonly kind: "already-linked" }
  /** Container does not exist (or not in this org). Use case maps this to NO_PROJECT_ROLE -- indistinguishable from "no role". */
  | { readonly kind: "project-not-found" };

export interface ProjectResourcePort {
  /**
   * All resources of a project (six kinds since #4615: link table + existing interview `project_id`), in one query.
   * `null` = container does not exist (or not in this org); `[]` = exists with no linked resources.
   */
  listProjectResources(orgId: OrgId, projectId: string): Promise<Guarded<readonly ProjectResourceRow[] | null>>;
  /**
   * Resource exists and `ownerUserId` is its owner. "Does not exist" and "not yours" both return `false` --
   * per contract `RESOURCE_NOT_FOUND` comment: do not leak the existence of others' resources.
   */
  isOwnedResource(orgId: OrgId, kind: ProjectLinkableResourceKind, resourceId: string, ownerUserId: string): Promise<boolean>;
  /** Idempotent: already linked to **this** project => `already-linked`; linked to another project => re-linked here (`linked`). */
  linkResource(input: {
    readonly orgId: OrgId;
    readonly projectId: string;
    readonly kind: ProjectLinkableResourceKind;
    readonly resourceId: string;
    readonly linkedBy: string;
  }): Promise<LinkResourceOutcome>;
  /** Returns whether a row was actually deleted (not linked to this project => `false`). */
  unlinkResource(orgId: OrgId, projectId: string, kind: ProjectLinkableResourceKind, resourceId: string): Promise<boolean>;
}
