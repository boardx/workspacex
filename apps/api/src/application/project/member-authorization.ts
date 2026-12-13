/**
 * F125 UC-P9 -- Who can add / change role / remove members ("grantor" check), shared by all three use cases.
 *
 * ## 2026-08-06 human ruling / #614 (same pattern as #608): org-layer bypass widened to `lead || admin`
 *
 * **Three distinct questions -- conflating them already caused a bug, so each is spelled out separately:**
 *
 *   1. **Can create a project** (`canCreateProject`, #608) -- `lead || admin`.
 *   2. **Can invoke "manage project members"** (this function, #614) -- now also `lead || admin`.
 *   3. **Does creating a project automatically grant a project role** (Q-4②) -- ⚠ **Overturned by 2026-08-16 human ruling**:
 *      now **yes**, written in the same transaction by `PgProjectRepository.create()` (`facilitator`), bypassing
 *      `addProjectMember` and this function. When this file was written, Q-4② was still "never", and the org-layer
 *      override in (2) below was specifically for "creator created the project without joining it" -- after the reversal,
 *      creators no longer hit that case (they now have a real `facilitator` row and take path 1).
 *      **The override itself does not need to be deleted**: it covers the broader edge "`lead`/`admin` managing **any**
 *      project's members" (whether they created it or not), which remains a valid path for non-members --
 *      the original example (the creator themselves) is simply no longer its sole or typical trigger.
 *
 * #614 widens item 2. Rationale: `admin` could already create projects (#608) but lacked permission to add themselves --
 * `POST /projects` 201 followed by `POST /projects/:id/members` 403 `ORG_ROLE_INSUFFICIENT` (observed, not guessed),
 * locking the creator out of their own project. Also consistent with the existing precedent in `list-projects.ts:84`:
 * `isManager = orgRole === "lead" || orgRole === "admin"` -- this function is simply the second site referencing
 * "management responsibility is org-scoped".
 *
 * ⚠ **This is NOT a third "create = grant" loophole**: path 2 still **neither reads nor writes** project roles,
 *   merely allowing the management action to be invoked. After an admin adds someone (or themselves), the project
 *   role is the result of `addProjectMember`'s **separate write operation**, not a side effect of this function.
 *
 * UC-00.3 R1 lists three actors for this use case: facilitator (`facilitator`), project lead (org role `lead`/`admin`),
 * and org admin (`admin`, boundary in R5) -- R5 originally addressed `admin`'s **read** exception (`purpose: "audit"`, D-18),
 * whereas this widening is for **write**, a **different edge** decided on the same day with the same shape as #608.
 *
 * Thus two independent paths can pass (not two values of the same criterion):
 *   1) Project role `facilitator` -- "facilitation" extends to "facilitator manages members", via `member.manage`
 *      added to `project-role-matrix.ts` (same matrix usage as F119).
 *   2) Org role `lead` or `admin` -- Q-4② ruled "`lead` has management rights (not content read rights) on projects
 *      they created without joining", and #614 expanded this org-role check to `admin`; this path **does not check
 *      project roles**, because Q-4② specifically describes a user who may have no membership row in the project at all,
 *      so requiring a project-layer pass would make Q-4② unsatisfiable.
 *
 * ## Why the contract lists `NO_PROJECT_ROLE` / `PROJECT_ROLE_INSUFFICIENT` / `ORG_ROLE_INSUFFICIENT` together
 *
 * Compare with `archiveProject.err` (only `ORG_ROLE_INSUFFICIENT`, since archiving only uses `canCreateProject`):
 * `addProjectMember.err` / `changeProjectRole.err` / `removeProjectMember.err` all additionally declare `NO_PROJECT_ROLE`
 * and `PROJECT_ROLE_INSUFFICIENT` -- if this check were org-layer only like archiving, both codes would be permanently
 * unreachable across all three operations. Having all three codes appear together exclusively on these three operations
 * is direct evidence that this check spans two layers where either layer may reject.
 *
 * => Four non-overlapping outcomes:
 *   Project role is `facilitator`                        -> allow
 *   Project role is not `facilitator` (holds some role)  -> `PROJECT_ROLE_INSUFFICIENT`
 *     ⚠ **Not** overridden by org role `lead` -- Q-4② covers "created without joining" (no project role), not
 *       "already holds a non-facilitator project role". Someone who joined as `member`/`groupLead`/`observer` should
 *       not gain member-management rights merely because they are also org `lead` -- that would undermine the four project roles.
 *   No project role AND org role is `lead`/`admin`       -> allow (Q-4②, widened to `admin` in #614)
 *   No project role AND org role is neither `lead`/`admin` -> `ORG_ROLE_INSUFFICIENT`
 *   No project role AND no org role                      -> `NO_PROJECT_ROLE` (I-P9: normal state)
 */
import type { OrgId } from "../../domain/org-id";
import { projectLayerAllows, type ProjectLayerInput } from "../../domain/identity/permission-decision";
import type { ProjectAction } from "../../domain/identity/project-role-matrix";
import type { IdentityRepository, OrgMembershipRow } from "../identity/ports";
import { resolveProjectLayer } from "../identity/project-layer";
import { ProjectError } from "./errors";

export const MANAGE_MEMBERS_ACTION = "member.manage" as const;
/**
 * #4584: project-layer action for updating project settings (AI permissions). Shares the same two-layer OR gate and
 * role row (`facilitator`) as `member.manage`, differing only in the container allowlist: leads of research projects /
 * user insights can change settings but cannot manage workshop rosters.
 */
export const MANAGE_SETTINGS_ACTION = "settings.manage" as const;

export interface AuthorizeManageMembersInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

/**
 * `action` defaults to `member.manage` (the three F125 use cases); `updateProjectAiSettings` passes `settings.manage` (#4584).
 *
 * #4584: project-layer identity is read via `resolveProjectLayer` (the same assembly point as `authorize()`), rather than
 * reading `findProjectMembership` directly -- otherwise leads of research projects / user insights would always appear as
 * having "no project role" here. Permission check uses `projectLayerAllows` (role matrix AND container allowlist), the same
 * expression as `decide()`.
 */
export async function authorizeManageMembers(
  identity: IdentityRepository,
  input: AuthorizeManageMembersInput,
  action: ProjectAction = MANAGE_MEMBERS_ACTION,
): Promise<void> {
  let orgMembership: OrgMembershipRow | null;
  let projectLayer: ProjectLayerInput;
  try {
    orgMembership = await identity.findOrgMembership(input.actorId, input.orgId);
    projectLayer = await resolveProjectLayer(identity, {
      userId: input.actorId,
      projectId: input.projectId,
      orgId: input.orgId,
      orgRole: orgMembership?.orgRole ?? null,
    });
  } catch {
    // Always deny when the decision service is unavailable; never fail open -- same as `archive-project.ts` / `create-project.ts`.
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (projectLayerAllows(projectLayer, action)) {
    return; // (1) facilitator (research project / user insights: lead, with action in container allowlist)
  }
  // (2) Q-4② management override. #614: org-role criterion widened from `lead` only to `lead` or `admin`
  //     (same pattern as #608; `isManager` in `list-projects.ts` already uses this criterion).
  //     ⚠ Still checks only "can invoke"; neither reads nor writes `project_memberships` -- Q-4② untouched.
  if (orgMembership?.orgRole === "lead" || orgMembership?.orgRole === "admin") {
    return;
  }

  if (projectLayer.role !== null) throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  if (orgMembership !== null) throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  throw new ProjectError("NO_PROJECT_ROLE");
}
