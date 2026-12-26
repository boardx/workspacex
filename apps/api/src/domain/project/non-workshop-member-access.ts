/**
 * Project Hub B3-T5 (#4499) -- single authorization rule for reading/managing member rosters
 * of non-workshop containers (only `general` since #4615).
 *
 * ## Why not `authorize()`
 *
 * `authorize()` reads `project_memberships` (four workshop roles, I-P6), which is always empty
 * for non-workshop containers. Non-workshop memberships live in `general_project_members`
 * (U-1 ruling B: `owner` / `collaborator`). This function produces a `PermissionDecision` for
 * `discloseDecided()` to unwrap `Guarded<T>` (same pattern as `domain/whiteboard/access-decision.ts`).
 *
 * ## Decision table (implements contract `addNonWorkshopMember`)
 *
 *   read:   listed member (either tier) or org `lead` / `admin` -> allow
 *           in org but unlisted -> NO_PROJECT_ROLE; not in org -> NO_PROJECT_ROLE
 *   manage: container `owner` -> allow
 *           container `collaborator` -> PROJECT_ROLE_INSUFFICIENT
 *           unlisted, container has NO owner yet, org `lead` / `admin` -> allow (bootstrap first owner)
 *           unlisted, otherwise in org -> ORG_ROLE_INSUFFICIENT
 *           not in org -> NO_PROJECT_ROLE
 *
 * `reason` is the `project.ProjectReason` thrown by the use case; `decision.reasonCode` is
 * the `identity.PermissionReason` used only for disclosure (`projectLayer` is `null` because
 * two tiers do not fit the four-role workshop enum).
 *
 * ## #4584: Other reads/writes inside the container (`nonWorkshopProjectLayer`)
 *
 * Overview, sources, mounted resources, AI settings, and project brain go through `authorize()`.
 * When no workshop membership exists, `application/identity/project-layer.ts` maps the
 * non-workshop tier via `nonWorkshopProjectLayer`:
 *
 *   owner                          -> `facilitator` row (full read + settings)
 *   collaborator                   -> `member` row (read + content writes, no settings)
 *   unlisted org `lead` / `admin`  -> `observer` row (`read.published` only)
 *   others                         -> `null` (NO_PROJECT_ROLE / ADMIN_NOT_SUPERUSER)
 *
 * Workshop-only mechanics are blocked centrally by `containerKind` + `NON_WORKSHOP_CONTAINER_ACTIONS`.
 */
import { identity, project } from "@repo/contracts";
import type { z } from "zod";
import type { OrgRole, ProjectRole } from "../identity/roles";
import type { PermissionDecision, ProjectLayerInput } from "../identity/permission-decision";

export type NonWorkshopMemberRole = z.infer<typeof project.NonWorkshopMemberRole>;
export type NonWorkshopMemberAction = "read" | "manage";

export interface NonWorkshopMemberAccessInput {
  readonly aidt?: boolean;
  readonly aidtAdmin?: boolean;
  readonly decisionId: string;
  readonly action: NonWorkshopMemberAction;
  /** Caller's role in this organization; `null` = not an org member. */
  readonly orgRole: OrgRole | null;
  /** Caller's tier on this container's member roster; `null` = not listed. */
  readonly memberRole: NonWorkshopMemberRole | null;
  /** Whether the container already has at least one owner (controls org-layer bootstrap bypass). */
  readonly containerHasOwner: boolean;
}

export interface NonWorkshopMemberAccessVerdict {
  readonly decision: PermissionDecision;
  /** `null` = allowed; otherwise the `ProjectReason` code for the use case to throw. */
  readonly reason: z.infer<typeof project.ProjectReason> | null;
}

const ORG_MANAGERS: readonly OrgRole[] = ["lead", "admin"];

export function decideNonWorkshopMemberAccess(input: NonWorkshopMemberAccessInput): NonWorkshopMemberAccessVerdict {
  const isOrgManager = input.orgRole !== null && ORG_MANAGERS.includes(input.orgRole);
  let reason: NonWorkshopMemberAccessVerdict["reason"] = null;

  if (input.aidt && (!input.orgRole || !input.memberRole)) {
    // An organization role or pending invitation alone never admits someone to a classroom.
    reason = "NO_PROJECT_ROLE";
  } else if (input.action === "read") {
    if (input.memberRole === null && !isOrgManager) reason = "NO_PROJECT_ROLE";
  } else if (input.memberRole === "collaborator" && !(input.aidt && input.aidtAdmin)) {
    reason = "PROJECT_ROLE_INSUFFICIENT";
  } else if (input.memberRole === null) {
    if (input.orgRole === null) reason = "NO_PROJECT_ROLE";
    else if (!(isOrgManager && !input.containerHasOwner)) reason = "ORG_ROLE_INSUFFICIENT";
  }

  const allowed = reason === null;
  const decision = identity.PermissionDecision.parse({
    allowed,
    orgLayer: { role: input.orgRole, teamId: null, passed: input.orgRole !== null },
    projectLayer: null,
    scopeLayer: { scope: "org-wide", passed: allowed },
    reasonCode: allowed
      ? null
      : reason === "PROJECT_ROLE_INSUFFICIENT"
        ? "PROJECT_ROLE_INSUFFICIENT"
        : input.orgRole === null
          ? "NO_ORG_MEMBERSHIP"
          : "NO_PROJECT_ROLE",
    decisionId: input.decisionId,
  });
  return { decision, reason };
}

export type NonWorkshopContainerKind = Exclude<z.infer<typeof project.ProjectKind>, "workshop">;

/** Closed mapping from the two non-workshop tiers to the borrowed row in the four-role matrix. */
export const NON_WORKSHOP_TIER_PROJECT_ROLE: Readonly<Record<NonWorkshopMemberRole, ProjectRole>> = {
  owner: "facilitator",
  collaborator: "member",
};

/** Borrowed row for unlisted org `lead` / `admin`: read-only published content (see #4584 above). */
export const NON_WORKSHOP_ORG_READER_PROJECT_ROLE: ProjectRole = "observer";

export interface NonWorkshopProjectLayerInput {
  readonly containerKind: NonWorkshopContainerKind;
  /** Caller's tier on this container's member roster; `null` = not listed. */
  readonly memberRole: NonWorkshopMemberRole | null;
  /** Caller's role in this organization; `null` = not an org member. */
  readonly orgRole: OrgRole | null;
}

/** Maps a non-workshop container identity to `decide()`'s project-layer input. Pure function. */
export function nonWorkshopProjectLayer(input: NonWorkshopProjectLayerInput): ProjectLayerInput {
  let role: ProjectRole | null = null;
  if (input.memberRole !== null) role = NON_WORKSHOP_TIER_PROJECT_ROLE[input.memberRole];
  else if (input.orgRole !== null && ORG_MANAGERS.includes(input.orgRole)) role = NON_WORKSHOP_ORG_READER_PROJECT_ROLE;
  // Non-workshop containers have no breakout groups and no host (F128).
  return { role, groupId: null, isHost: false, containerKind: input.containerKind };
}
