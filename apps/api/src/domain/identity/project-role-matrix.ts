/**
 * What each project role may do. Single source for the four-role permission matrix
 * (UC-0.3 R5, acceptance V4).
 *
 * ## Why this lives in the domain and not (yet) in `@repo/contracts`
 *
 * The frontend will eventually need it, to render affordances per role. When that day
 * comes the correct move is to MOVE it into `packages/contracts` -- never to copy it.
 * A second copy on the frontend is precisely how "the same fact in two places" starts, and
 * a permission matrix drifting between UI and server does not fail loudly: the UI simply
 * offers a button the server rejects, or hides one the server would have allowed.
 * `no-frontend-copy` in the F01 tests guards that.
 *
 * It is not in the contract today because the API contract types `action` as an open
 * string, and tightening that to a closed enum would amend a bundle that has already been
 * signed. Widening the contract is a sign-off decision, not an implementation one.
 */
import type { project } from "@repo/contracts";
import type { z } from "zod";
import type { ProjectRole } from "./roles";

/**
 * The action vocabulary, transcribed from UC-0.3 R5. Each entry cites the row it came from,
 * so a future reader can check the transcription rather than trust it.
 */
export const PROJECT_ACTIONS = [
  /* facilitator row: "controls the room" */
  "agendaSegment.advance",        // Advance segment
  "agendaSegment.broadcast",      // Broadcast
  "agendaSegment.timer",          // Timer
  "agendaSegment.group",          // Group
  "agendaSegment.bulkConfirm",    // Bulk confirm
  /**
   * #493 (canvas bundle · uc-7-2 `bindTemplateToSegment`): bind a canvas template to an agenda segment.
   * ⚠ `usecases.md` `pre:` names only "facilitator", so this belongs strictly in the facilitator
   *   row — same criterion as `bindSkillToSegment` in the same bundle ("members cannot attach
   *   skills themselves", uc-7-4 R7). It belongs to `agendaSegment.*` rather than `content.*`
   *   because binding changes segment orchestration, not live participation like posting notes;
   *   putting it in `content.*` would let members alter orchestration.
   * ⚠ Placed in this matrix instead of a canvas-specific predicate: template registry writes
   *   (publish/archive...) check org admin (`canMutateCapabilities`), whereas USING a template
   *   checks project facilitator — two checks, both anchored in existing single sources of truth.
   */
  "agendaSegment.bindTemplate",   // Bind canvas template to segment (#493)
  /**
   * #1468 (canvas bundle · uc-7-4 R7 `bindSkillToSegment`): bind a skill to an agenda segment.
   * ⚠ Same group and row as above for the exact same reason — `usecases.md` `pre:` states
   *   "facilitator (members cannot attach skills themselves, uc-7-4 R7)", making the parenthetical
   *   the sole explicit negation for this action. Binding modifies segment orchestration rather
   *   than live participation, so it belongs to `agendaSegment.*` instead of `content.*`.
   * ⚠ This is a direct transcription, not an analogy (contrast with `agendaSegment.create` below):
   *   the UC table contains this row explicitly.
   */
  "agendaSegment.bindSkill",      // Bind skill to segment (#1468)
  /**
   * #627 (`createAgendaSegment`, `usecases.md` UC-P6): ⚠ Analogy, NOT a direct transcription —
   * unlike other entries here, UC-P6's table has no "Permissions" row (whereas UC-P7 does), so
   * the signed-off use case is silent on who may create a segment. When no row exists to
   * transcribe, this file extends an established convention rather than inventing a new ruling
   * (see `content.renameFile` below). Here we extend the `agendaSegment.*` group's existing
   * logic: if binding to an existing segment is facilitator-only orchestration, creating a new
   * segment is even more directly orchestration and cannot be looser => facilitator row.
   * Note: this is an implementer's analogy, not a human ruling — if human review later widens
   * UC-P6 (e.g. to allow groupLead), update this row accordingly.
   */
  "agendaSegment.create",
  /* groupLead row: "runs their own group" */
  "group.submitOutput",   // Submit group output
  "group.confirmNode",    // Confirm group node
  /* member row: "participates" */
  "content.postNote",     // Post sticky note
  "content.speak",        // Speak
  "content.vote",         // Vote
  /**
   * F34 (files bundle · uc-22-1 `renameArtifact`): concrete shape of "caller has write access".
   * ⚠ No signed-off UC pins "who can rename a file" to a specific role — `usecases.md` only
   *   says "pre: caller has write permission". Following the existing `content.*` precedent
   *   (facilitator/groupLead/member may write; observer may not), this extends the "non-observer
   *   can write" convention rather than issuing a new ruling. If F35 (`uploadArtifact`) needs
   *   finer role granularity, update this matrix rather than adding a side-channel check.
   */
  "content.indexFile",    // Rebuild derived search index; follows the same existing file-write roles.
  "content.renameFile",   // Rename file (follows contract, see N-23)
  /**
   * #4615 (PROP-PROJECT-WORKSPACE-001 §3.2, 2026-09-29 human ruling #4: "project members can
   * automatically edit whiteboards attached to the project"):
   * Project-layer edit source for project-attached whiteboards. Unioned with the whiteboard's
   * own member table (`projectWhiteboardRole` / `unionWhiteboardRole` in
   * `domain/whiteboard/access-decision.ts`), not replacing it.
   * ⚠ Why not reuse `content.postNote`: that is live workshop participation and is deliberately
   *   excluded from the non-workshop whitelist; opening it would expose live canvas endpoints.
   *   Whiteboard editing is general project content write, so it gets its own action and whitelist
   *   entry. Follows `content.*` convention: facilitator / groupLead / member can write; observer
   *   is read-only (reads via `read.published`).
   */
  "content.editWhiteboard",
  /**
   * F45 (files bundle · uc-22-4 `previewDeleteImpact`/`requestDeletion`): concrete shape of
   * "caller is project lead". ⚠ `usecases.md` `pre` says "project lead", which is not a value
   * in the four-role enum — following this file's `facilitator` row definition ("controls the
   * room"), facilitator is mapped as project lead by convention rather than ruling on R10
   * ("whether facilitator/groupLead may initiate deletion [TBD]"). Omitting groupLead is a
   * conservative default (mirroring `files.KNOWN_CONTRACT_GAPS.FS5`); if a future ruling
   * reverses this, update it here rather than adding a separate check outside the matrix.
   */
  "artifact.requestDeletion", // Request deletion / preview delete impact (F45)
  /**
   * F46 (files bundle · uc-22-4 `listTrashQueue`/`retryCascade`/`revokeDeletion`/
   * `applyLegalHold`/`releaseLegalHold`): concrete shape of "caller is compliance lead".
   * ⚠ `usecases.md` lists "compliance lead" in `pre` for all five operations, which does not
   *   exist in the four-role project enum and is a different layer from `identity.OrgRole`
   *   `compliance` — see `files.KNOWN_CONTRACT_GAPS.FS9` (do not invent a fifth project role).
   *   Extending the same precedent as `artifact.requestDeletion` (facilitator = "controls the
   *   room"), facilitator is currently the closest role to "ultimately responsible for project
   *   content", and the trash queue requires requester and handler roles to overlap without
   *   deadlock in a four-role world. When FS9 is resolved (if a fifth role is added), move
   *   this action from facilitator to the new role here instead of bypassing this matrix.
   */
  "artifact.complianceOps", // Trash queue / legal hold apply & release / retry cascade / revoke deletion (F46)
  /**
   * F125 (project bundle · UC-P9 `addProjectMember`/`changeProjectRole`/`removeProjectMember`):
   * Project-layer half of "who can add/change/remove members". UC-00.3 R1 lists facilitator
   * as an actor ("room controller") and R3 step 1 says "granter operates". Since no signed-off
   * UC puts this action in the R5 table, this extends facilitator's "controls the room" role
   * by convention (same as `content.renameFile`), not as a new ruling.
   * ⚠ Facilitator-only: groupLead/member/observer cannot manage others' project memberships.
   *   This does not conflict with Q-4 #2 ("org `lead` manages self-created projects they have
   *   not joined") — that org-layer bypass does not go through this matrix; see the two-layer
   *   OR gate in `application/project/member-authorization.ts`.
   */
  "member.manage",        // Add / change role / remove member (F125)
  /**
   * #4584: project-layer half of project settings (currently only `updateProjectAiSettings`).
   * ⚠ Previously AI settings writes reused `member.manage` ("project facilitator or org
   *   lead/admin", B2-S5 #4429). Split out solely for research / user-insight containers: their
   *   owners must edit AI settings but CANNOT manage the four-role workshop roster (blocked by
   *   F128 composite FK at the DB layer; those containers use T5 `/collaborators`). Sharing one
   *   action forced `kind` branches in use cases, which #4584 eliminates.
   * ⚠ Zero behavior change for workshops: facilitator-only, same row as `member.manage`.
   */
  "settings.manage",      // Edit project settings (AI permissions, #4584)
  /* read surfaces, split by what each role may see */
  "read.ownGroup",        // Own group content
  "read.allHands",        // All-hands shared content
  "read.published",       // Published and redacted content
  "read.rawTranscript",   // Raw transcript (forbidden for observers unless separately granted)
  "read.privateChat",     // Private chat (forbidden for observers)
] as const;

export type ProjectAction = (typeof PROJECT_ACTIONS)[number];

/**
 * The matrix itself.
 *
 * Note what the observer row is NOT: it is not "everything minus writes". Observers are
 * explicitly barred from raw transcripts and private chat even though those are reads --
 * "read-only" and "may read everything" are different claims, and conflating them is how a
 * read-only role ends up with the most sensitive material in the room.
 */
export const PROJECT_ROLE_MATRIX: Readonly<Record<ProjectRole, readonly ProjectAction[]>> = {
  // Controls the room; sees everything in it. Multiple instances allowed (O-03).
  facilitator: [
    "agendaSegment.advance", "agendaSegment.broadcast", "agendaSegment.timer", "agendaSegment.group", "agendaSegment.bulkConfirm",
    "agendaSegment.bindTemplate", "agendaSegment.bindSkill", "agendaSegment.create",
    "group.submitOutput", "group.confirmNode",
    "content.postNote", "content.speak", "content.vote", "content.renameFile", "content.indexFile", "content.editWhiteboard", "member.manage",
    "settings.manage",
    "artifact.requestDeletion", "artifact.complianceOps",
    "read.ownGroup", "read.allHands", "read.published", "read.rawTranscript", "read.privateChat",
  ],
  // Runs their own group. No room control: they cannot advance the stage for everyone.
  groupLead: [
    "group.submitOutput", "group.confirmNode",
    "content.postNote", "content.speak", "content.vote", "content.renameFile", "content.indexFile", "content.editWhiteboard",
    "read.ownGroup", "read.allHands", "read.published",
  ],
  // Participates. Cannot submit on the group's behalf or confirm its nodes.
  member: [
    "content.postNote", "content.speak", "content.vote", "content.renameFile", "content.indexFile", "content.editWhiteboard",
    "read.ownGroup", "read.allHands", "read.published",
  ],
  // Read-only, and narrower than "read": no raw transcript, no private chat, no own-group
  // internals -- only what has been published and redacted.
  observer: ["read.published"],
} as const;

/** Actions that write. Used to assert the observer row never gains one. */
export const WRITE_ACTIONS: readonly ProjectAction[] = PROJECT_ACTIONS.filter(
  (a) => !a.startsWith("read."),
);

export function roleAllows(role: ProjectRole, action: string): boolean {
  return (PROJECT_ROLE_MATRIX[role] as readonly string[]).includes(action);
}

/** Is this a known action? An unknown action must be DENIED, never waved through. */
export function isKnownAction(action: string): action is ProjectAction {
  return (PROJECT_ACTIONS as readonly string[]).includes(action);
}

/* ───────────────────── #4584: Matrix subset available to non-workshop containers ───────────────────── */

export type ContainerKind = z.infer<typeof project.ProjectKind>;

/**
 * Single whitelist of project-layer actions allowed in non-workshop containers (only `general`
 * since #4615).
 *
 * Non-workshop container tiers (owner / collaborator in `general_project_members`) are mapped
 * by `application/identity/project-layer.ts` onto a row of the four-role matrix (mapping table
 * in `domain/project/non-workshop-member-access.ts`), then intersected with this whitelist:
 * the mapping borrows only read/write depth, never live workshop mechanics.
 *
 * Excluded actions (always `PROJECT_ROLE_INSUFFICIENT` for non-workshop containers):
 *   - `agendaSegment.*` — agenda / segment / timer / broadcast / binding (workshop orchestration);
 *   - `group.*`, `read.ownGroup` — non-workshop containers have no breakout groups;
 *   - `content.postNote` / `content.speak` / `content.vote` — live participation;
 *   - `member.manage` — workshop four-role roster (non-workshop rosters use T5 `decideNonWorkshopMemberAccess`).
 *
 * ⚠ Whitelist, not blacklist: any new action added to the matrix defaults to CLOSED for
 *   non-workshop containers until explicitly added here.
 */
export const NON_WORKSHOP_CONTAINER_ACTIONS: readonly ProjectAction[] = [
  "content.renameFile", "content.indexFile",
  // #4615: whiteboards attached to general projects are editable by owners / collaborators (human ruling #4).
  "content.editWhiteboard",
  "settings.manage",
  "artifact.requestDeletion", "artifact.complianceOps",
  "read.allHands", "read.published", "read.rawTranscript", "read.privateChat",
];

/** Whether this action is in scope for the given container kind (workshops allow the full matrix). */
export function containerAllows(kind: ContainerKind, action: string): boolean {
  if (kind === "workshop") return true;
  return (NON_WORKSHOP_CONTAINER_ACTIONS as readonly string[]).includes(action);
}
