/**
 * Failure surface for the `project` bundle -- one class carrying a member of contract `project.ProjectReason`.
 *
 * One class instead of one per code: same reason as `OrgAdminError` / `AuthError` -- the interface
 * layer maps them into a single response shape; splitting into multiple classes invites separate
 * `catch` blocks that diverge into different response shapes.
 *
 * ⚠ Codes are a **closed enum in the contract**, not free-form strings: every member of
 *   `ProjectReason` must appear in some operation's `err` (contract header verbatim), so never
 *   invent an extra one here.
 */
import { project } from "@repo/contracts";
import type { z } from "zod";

export type ProjectReasonCode = z.infer<typeof project.ProjectReason>;

export class ProjectError extends Error {
  readonly reasonCode: ProjectReasonCode;

  constructor(reasonCode: ProjectReasonCode) {
    // Message is for logs only (`lint-error-leak` forbids the interface layer from reading `.message`).
    super(reasonCode);
    this.reasonCode = reasonCode;
    this.name = "ProjectError";
  }
}

/**
 * F124 / U-2(2) -- "reject archiving when an `active` agenda segment exists" was adopted by human
 * decision, but that decision **deliberately left the error code unnamed** (`KNOWN_CONTRACT_GAPS.P7`
 * in `packages/contracts/src/project.ts` verbatim: "this file does not invent it"), so
 * `archiveProject.err` only has `["ORG_ROLE_INSUFFICIENT","PROJECT_ARCHIVED","AUTH_SERVICE_UNAVAILABLE"]`
 * and cannot express this decided failure.
 *
 * ⚠ This is NOT a fourth `reasonCode` on `ProjectError`: `ProjectReason` is a closed enum where
 * every member must appear in some operation's `err` (contract header verbatim); inventing an
 * unsigned-off literal would turn a sign-off action into a silent implementation change.
 *
 * ⇒ This class carries **no** `reasonCode`. When the `interface` layer catches it, it can only throw
 * a bare 400 without a `reasonCode` field (see `interface/controllers/project.controller.ts`),
 * matching the feature notes ("can only land as a codeless 400") -- faithfully reflecting the
 * contract state instead of fabricating an unendorsed response shape.
 *
 * The need for a human-assigned code name was reported on the issue before implementation; until
 * added, callers (frontend / future script consumers) have no string to branch on and must handle
 * a bare 400. This is known, reported behavior, not an omission of this feature.
 */
export class ProjectArchiveBlockedByActiveSegmentError extends Error {
  constructor() {
    super("archive rejected: workshop has an active agenda segment (U-2(2), code intentionally unnamed — see KNOWN_CONTRACT_GAPS.P7)");
    this.name = "ProjectArchiveBlockedByActiveSegmentError";
  }
}

/**
 * F125 / `addProjectMember` -- the target user already has a membership row in this project
 * (primary key `(user_id, project_id)` conflict).
 *
 * Same situation as `ProjectArchiveBlockedByActiveSegmentError`: `addProjectMember.err` in
 * `packages/contracts/src/project.ts` only has `["NO_PROJECT_ROLE","PROJECT_ROLE_INSUFFICIENT",
 * "ORG_ROLE_INSUFFICIENT","PROJECT_ARCHIVED","AUTH_SERVICE_UNAVAILABLE"]` -- none covers
 * "already a member", and `usecases.md` has no exception flow for it (uc-00-3 R4 stops at E7
 * concurrent role change, which is `changeProjectRole`, not duplicate `add`).
 *
 * ⇒ This class carries **no** `reasonCode`, so the `interface` layer lands a codeless 400 --
 * faithfully reflecting the contract without inventing an unsigned-off literal (`ProjectReason` is
 * a closed enum; additions require sign-off).
 */
export class ProjectMemberAlreadyExistsError extends Error {
  constructor() {
    super("add rejected: this user already has a membership row in this project (PK conflict, no dedicated reasonCode in addProjectMember.err)");
    this.name = "ProjectMemberAlreadyExistsError";
  }
}

/**
 * Project Hub B3-T5 (#4499) / `listNonWorkshopMembers` · `addNonWorkshopMember` ·
 * `removeNonWorkshopMember` -- caller invoked one of these three `collaborators` routes on a
 * **workshop** container.
 *
 * Contract header verbatim: this is "caller used the wrong route" (same as `project_id_mismatch`:
 * body projectId disagrees with path), not a business decision, so it does not consume a
 * `ProjectReason` slot. The `interface` layer maps it to `BadRequestException("project_kind_mismatch")` --
 * a 400 with no `reasonCode` field, identical in shape to `project_id_mismatch`.
 *
 * ⚠ Thrown only for **org members**: non-members are denied first with `NO_PROJECT_ROLE` (403),
 *   otherwise an outsider could use 400 vs 403 to probe whether an ID is an existing workshop.
 *   See `list-non-workshop-member.ts`.
 */
export class ProjectKindMismatchError extends Error {
  constructor() {
    super("collaborators routes are for general projects only; this container is a workshop (400 project_kind_mismatch, no reasonCode)");
    this.name = "ProjectKindMismatchError";
  }
}
