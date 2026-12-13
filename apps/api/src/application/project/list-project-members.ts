/**
 * UC-P9 `listProjectMembers` -- Read side of the member roster (#609, coord-main 2026-08-06 ruling,
 * ADR-023 contract-delta, pending human countersignature in bundle `design-signoff.md`).
 *
 * ## This closes "unreachable", not "broken"
 *
 * All three member-write operations in this bundle exist (F125 passing), with zero read operations.
 * `changeProjectRole` / `removeProjectMember` both require a `userId`, yet callers had no way to
 * know which `userId`s exist in the project -- the UI could not be built not because those three
 * endpoints were broken, but because they were **unreachable**.
 *
 * ## Permissions: reuse `read.published`, do not invent a new action verb
 *
 * Same literal as `OVERVIEW_READ_ACTION` in `get-project-overview.ts` and
 * `LIST_AGENDA_SEGMENTS_ACTION` in `list-agenda-segments.ts`, each declared locally (no cross-use-case
 * import) for the same reason noted in those headers. #609 ruled verbatim: the roster is a natural
 * refinement of `getProjectOverview.out.roleCounts` (which already gives project members the
 * **headcounts** per role); going from "3 members" to "who those 3 members are" adds no new
 * visibility tier; **all four project roles (including `observer`) can read it** -- observers are
 * explicitly barred from raw transcripts and private chats, not names.
 *
 * ⇒ `PROJECT_ROLE_INSUFFICIENT` is unreachable on this action (all four roles hold `read.published`
 *   in `project-role-matrix.ts`) and absent from contract `err`: any denial folds into
 *   `NO_PROJECT_ROLE`, matching `listAgendaSegments`'s catch-all.
 *
 * ## ⚠ `kind='workshop'` only: non-workshop containers return `members: null`, **not an empty array**
 *
 * U-1 only ruled on the data shape of the former `research_project` / `user_insight` kinds (merged
 * into `general` as of #4615); #609 stated "those two kinds are **not handled** by this operation;
 * the frontend explains explicitly rather than pretending an empty list". Since 2026-09-27 (#4499),
 * their roster uses a separate path `list-non-workshop-member.ts` (`/projects/:projectId/collaborators`,
 * two tiers owner/collaborator, no `projectRole` / `isHost`) -- differently shaped data is not
 * stuffed into `ProjectMemberEntry`, so this operation **still returns `null`** for them, meaning
 * "the roster lives on another path".
 *
 * An empty array would render "use another path" as a **normal empty state** -- identical in the UI.
 * So this branch is not defensive code: for non-workshops, we **do not query the roster**
 * (`listWorkshopMembers` is never called) and return `null`.
 *
 * ## "Container not found" and "you have no role" are deliberately indistinguishable
 *
 * Matches `get-project-overview.ts` on `snapshot === null` and `permission-decision.ts` header
 * verbatim: "`NO_PROJECT_ROLE` and 'project does not exist' must be indistinguishable".
 *
 * ## Repository failures are not translated into any contract code
 *
 * Identity service unavailable during `authorize()` → `AUTH_SERVICE_UNAVAILABLE` (present in
 * contract `err`, and "fail closed when decision service is unavailable", per
 * `member-authorization.ts`). However, **roster repository** failures have no contract code (this
 * operation's `err` has only two members; `getProjectOverview`'s `DEPENDENCY_UNAVAILABLE` is not
 * among them) -- so we do **not catch** them: let them propagate as 500 rather than disguising
 * "DB is down" as `NO_PROJECT_ROLE` or an empty roster. Inventing an unsigned-off code is also
 * outside this use case's authority.
 */
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import { ProjectError } from "./errors";
import type { ProjectMemberRosterEntry, ProjectMemberRosterRepository } from "./member-ports";

/** See file header "Permissions" section -- same literal as `OVERVIEW_READ_ACTION` in `get-project-overview.ts`. */
export const LIST_PROJECT_MEMBERS_ACTION = "read.published" as const;

export interface ListProjectMembersDeps {
  readonly auth: AuthorizeDeps;
  readonly roster: ProjectMemberRosterRepository;
}

export interface ListProjectMembersInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

export interface ListProjectMembersOutput {
  /** ⚠ `null` = roster for this container kind is not built here (design gap); `[]` = this workshop has zero members. */
  readonly members: readonly ProjectMemberRosterEntry[] | null;
}

export async function listProjectMembers(
  deps: ListProjectMembersDeps,
  input: ListProjectMembersInput,
): Promise<ListProjectMembersOutput> {
  let decision;
  try {
    decision = await authorize(deps.auth, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
      object: { kind: "project", id: input.projectId },
      action: LIST_PROJECT_MEMBERS_ACTION,
    });
  } catch {
    // Fail closed when the decision service is unavailable -- same as `member-authorization.ts`.
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }
  if (!decision.allowed) {
    // ⚠ Denial must **not** collapse into an empty roster: an empty array would silently allow
    //   an unauthorized read, whereas "no permission" and "workshop has no members" must stay distinct.
    throw new ProjectError("NO_PROJECT_ROLE");
  }

  const kind = await deps.roster.findProjectKind(input.orgId, input.projectId);
  // See file header: non-existent container and "exists but you have no role" must be indistinguishable externally.
  if (kind === null) throw new ProjectError("NO_PROJECT_ROLE");

  // ⚠ See file header: this branch is the sole runtime-observable form of #609 "kind='workshop' only".
  //   Non-workshop kinds **do not query the roster** and return null (not an empty array).
  if (kind !== "workshop") return { members: null };

  return { members: await deps.roster.listWorkshopMembers(input.orgId, input.projectId) };
}
