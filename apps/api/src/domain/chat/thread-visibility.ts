/**
 * Chat thread visibility rules -- all F108 rules live in this single pure module (no clock,
 * randomness, or I/O) so they can be exhaustively unit-tested (I-2).
 *
 * ## Two-layer intersection (I-2)
 *
 *   - Organization layer: membership and team scope (computed by phase-00 `identity.decide()`,
 *     never recomputed here)
 *   - Project layer: project role, group, and thread visibility scope (I-6 cross-group,
 *     I-7 member-private triad, I-5 observer downgrade)
 *
 * `allowed === orgLayerAllowed && projectLayerAllowed`; failing either layer denies.
 *
 * ## Known conflict with phase-00 role matrix (tracked for consistency review)
 *
 * `project-role-matrix.ts` grants `read.privateChat` only to `facilitator`, whereas chat
 * `domain.md` I-7 grants `member-private` to author + own `groupLead` + `facilitator`.
 * This module follows I-7 via the single named override `i7MemberPrivateOverride` without
 * mutating the phase-00 matrix.
 */
import { chat } from "@repo/contracts";
import type { z } from "zod";
import type { PermissionDecision } from "../identity/permission-decision";
import type { ContainerKind } from "../identity/project-role-matrix";
import type { ProjectRole } from "../identity/roles";

export type ChatVisibilityScope = z.infer<typeof chat.ChatVisibility>;

/** Closed five-value visibility scope enum derived from contract `chat.ChatVisibility`. */
export const CHAT_VISIBILITY_SCOPES: readonly ChatVisibilityScope[] = chat.ChatVisibility.options;

/**
 * Thread attributes needed for visibility evaluation (deliberately excludes title/body).
 *
 * ⚠ Since #594 (2026-08-06), `projectId` may be `null` for personal threads (not attached to
 *   any project). Personal threads use the separate creator-only rule `decidePersonalThreadRead`.
 */
export interface ThreadFacts {
  readonly threadId: string;
  readonly projectId: string | null;
  /** `null` for plenary / research-phase threads or personal threads (which have no groups). */
  readonly groupId: string | null;
  readonly visibilityScope: ChatVisibilityScope;
  readonly createdBy: string;
  readonly archived: boolean;
}

/**
 * Reader attributes from `resolveProjectLayer` (#4615: workshop role or mapped general-project tier).
 */
export interface ActorFacts {
  readonly userId: string;
  readonly projectRole: ProjectRole | null;
  readonly groupId: string | null;
  /** Omitted defaults to `workshop`. */
  readonly containerKind?: ContainerKind;
}

/**
 * #4615 (PROP-PROJECT-WORKSPACE-001 §3.3): non-workshop containers support only two scopes —
 * `private` (creator-only) and `plenary` (project-shared) — reusing existing contract values.
 */
export const NON_WORKSHOP_CHAT_SCOPES: readonly ChatVisibilityScope[] = ["private", "plenary"];

const isNonWorkshop = (actor: ActorFacts): boolean => (actor.containerKind ?? "workshop") !== "workshop";

/**
 * Maps a requested visibility scope for non-workshop containers: `private`/`member-private`
 * -> `private`; all others (including omitted) default to `plenary` (shared workspace).
 */
export function nonWorkshopChatScope(requested: string | null | undefined): ChatVisibilityScope {
  return requested === "private" || requested === "member-private" ? "private" : "plenary";
}

export type DeniedLayer = "organization" | "project";

export interface ChatVisibilityDecision {
  readonly allowed: boolean;
  /** Always equals `orgLayerAllowed && projectLayerAllowed` (I-2); kept separate for I-4 attribution. */
  readonly orgLayerAllowed: boolean;
  readonly projectLayerAllowed: boolean;
  /** Non-null single layer when denied (I-4); `null` when allowed. */
  readonly deniedLayer: DeniedLayer | null;
  readonly scope: ChatVisibilityScope;
  /** Whether observer read-only downgrade applies after admission (I-5). */
  readonly observerProjection: boolean;
}

/**
 * Readable set for `member-private` threads (I-7): author + own groupLead + facilitator.
 */
const MEMBER_PRIVATE_READERS = {
  /** Facilitators may read across groups (sole exception to I-6). */
  facilitator: "any-group",
  /** Group leads may read only within their own group. */
  groupLead: "same-group",
  /**
   * Members may read only their own threads.
   * ⚠ Note: the active control point for I-7 is `i7MemberPrivateOverride` below (because the
   *   base matrix denies `read.privateChat` to members).
   */
  member: "author-only",
  /** Observers are never allowed ("read-only" does not mean "read everything"). */
  observer: "never",
} as const satisfies Record<ProjectRole, string>;

/**
 * Project-layer visibility scope check (separate from write actions in `capabilitiesFor`).
 */
function scopeAllows(thread: ThreadFacts, actor: ActorFacts): boolean {
  const role = actor.projectRole;
  if (role === null) return false;

  // #4615: non-workshop containers fail closed on all scopes except `private` and `plenary`.
  if (isNonWorkshop(actor)) {
    if (thread.visibilityScope === "private") return actor.userId === thread.createdBy;
    if (thread.visibilityScope === "plenary") return true;
    return false;
  }

  const sameGroup = thread.groupId !== null && thread.groupId === actor.groupId;
  // I-6: cross-group access is denied for everyone except facilitators.
  const crossGroupBlocked = thread.groupId !== null && !sameGroup && role !== "facilitator";

  switch (thread.visibilityScope) {
    case "member-private": {
      const rule = MEMBER_PRIVATE_READERS[role];
      if (rule === "never") return false;
      if (rule === "any-group") return true;
      if (rule === "same-group") return sameGroup;
      // author-only: author themselves, still bound by same-group constraint.
      return actor.userId === thread.createdBy && sameGroup;
    }
    case "group-shared":
      // Visible to the whole group; observers do not belong to a group.
      if (role === "observer") return false;
      return !crossGroupBlocked;
    case "plenary":
      // Visible to all project members, including observers (with I-5 downgrade projection).
      return true;
    case "team-visible":
      // Research phase: team scope is enforced by the org layer (`decide().scopeLayer`).
      return !crossGroupBlocked;
    case "private":
      // Creator only; admin audit reads go through `decideAdminAuditRead`.
      return actor.userId === thread.createdBy;
  }
}

/**
 * Maps a thread read to its corresponding phase-00 role-matrix action.
 * Observers always check `read.published` (their sole matrix row).
 */
export function chatReadAction(thread: ThreadFacts, actor: ActorFacts): string {
  if (actor.projectRole === "observer") return "read.published";
  // #4615: non-workshop containers have no groups (`read.ownGroup`/`read.privateChat` are excluded);
  // `private` creator-only restriction is enforced by `scopeAllows` above.
  if (isNonWorkshop(actor)) return "read.allHands";
  switch (thread.visibilityScope) {
    case "member-private":
      return "read.privateChat";
    case "group-shared":
    case "private":
      return "read.ownGroup";
    case "plenary":
    case "team-visible":
      return "read.allHands";
  }
}

/**
 * Single named override where chat I-7 diverges from the phase-00 matrix (`read.privateChat`
 * is facilitator-only in the matrix, while I-7 allows same-group `groupLead` and author).
 */
function i7MemberPrivateOverride(thread: ThreadFacts, actor: ActorFacts): boolean {
  if (thread.visibilityScope !== "member-private") return false;
  const sameGroup = thread.groupId !== null && thread.groupId === actor.groupId;
  if (!sameGroup) return false;
  return actor.projectRole === "groupLead" || actor.userId === thread.createdBy;
}

/**
 * Two-layer intersection verdict (I-2 / I-4 / I-6 / I-7).
 * Consumes `base` from phase-00 `identity.decide()` and layers chat scope rules on top.
 */
export function decideThreadRead(input: {
  readonly thread: ThreadFacts;
  readonly actor: ActorFacts;
  readonly base: PermissionDecision;
}): ChatVisibilityDecision {
  const { thread, actor, base } = input;

  const orgLayerAllowed = base.orgLayer.passed;
  // Project layer requires both base project-layer pass (or named I-7 override) and scope pass.
  // The I-7 override never relaxes the org layer.
  const projectLayerAllowed =
    ((base.projectLayer?.passed ?? false) || i7MemberPrivateOverride(thread, actor)) &&
    scopeAllows(thread, actor);

  // I-2: strict conjunction of both layers.
  const allowed = orgLayerAllowed && projectLayerAllowed;

  return {
    allowed,
    orgLayerAllowed,
    projectLayerAllowed,
    // I-4: attribute denial to a single layer (org layer evaluated first).
    deniedLayer: allowed ? null : orgLayerAllowed ? "project" : "organization",
    scope: thread.visibilityScope,
    observerProjection: actor.projectRole === "observer",
  };
}

/**
 * #594 -- Visibility decision for personal threads (`projectId === null`), kept separate
 * from `decideThreadRead` because personal threads have no project role, group, or observer.
 *
 * Authoritative rule: creator-only (`actorUserId === thread.createdBy`) AND active org
 * membership (`orgLayerAllowed`). The early check in `resolve-visibility.ts` is only a
 * fast path; this line remains the canonical decision.
 */
export function decidePersonalThreadRead(input: {
  readonly thread: ThreadFacts;
  readonly actorUserId: string;
  readonly orgLayerAllowed: boolean;
}): ChatVisibilityDecision {
  const { thread, actorUserId, orgLayerAllowed } = input;
  const projectLayerAllowed = actorUserId === thread.createdBy;
  const allowed = orgLayerAllowed && projectLayerAllowed;
  return {
    allowed,
    orgLayerAllowed,
    projectLayerAllowed,
    deniedLayer: allowed ? null : orgLayerAllowed ? "project" : "organization",
    scope: thread.visibilityScope,
    observerProjection: false, // Personal threads have no observer concept
  };
}

/**
 * Capabilities for personal threads (bypasses `capabilitiesFor`, which keys on `ProjectRole`).
 * Creators get full read/write plus `artifact.land` (locked to `mode: "draft"` in
 * `land-as-artifact.ts` per 2026-08-21 ruling), while workshop-only capabilities
 * (`approval.decide`, `reassign`, `recording.stop`) are omitted.
 */
export const PERSONAL_THREAD_CAPABILITIES: readonly string[] = [
  "thread.read",
  "artifact.readonly",
  "composer.send",
  "thread.mutate",
  "artifact.land",
];

/**
 * Admin audit-read authorization (I-8 / O-04) returning a `PermissionDecision` for
 * `discloseDecided`. `projectLayer` is always `null` since admin audit read needs no project role.
 */
export function decideAdminAuditRead(input: {
  readonly decisionId: string;
  readonly orgRole: string | null;
  readonly teamId: string | null;
}): PermissionDecision {
  // Org admin only; `compliance` audits the chain itself, not project content (D-U3).
  const allowed = input.orgRole === "admin";
  return {
    allowed,
    orgLayer: {
      role: (input.orgRole ?? null) as PermissionDecision["orgLayer"]["role"],
      teamId: input.teamId,
      passed: allowed,
    },
    projectLayer: null,
    scopeLayer: { scope: "org-wide" as const, passed: allowed },
    /**
     * ⚠ Non-members and non-admin members share `NO_ORG_MEMBERSHIP` (same as `decideOrgExport`)
     *   to avoid leaking org existence; `interface` maps denials to `NOT_ORG_ADMIN` (403).
     */
    reasonCode: allowed ? null : "NO_ORG_MEMBERSHIP",
    decisionId: input.decisionId,
  };
}

/* ─────────────────────── Observer downgrade: omitted server-side (I-5) ─────────────────────── */

/**
 * Complete set of write capability flags — none may appear in an observer's response.
 * First five map to uc-8-5 / I-5; `thread.mutate` (#460) and `artifact.land` (#728) are
 * separate flags so the frontend omits unavailable buttons rather than inferring from `composer.send`.
 */
export const CHAT_WRITE_CAPABILITIES = [
  "composer.send",      // Composer input
  "approval.decide",    // Approval card (3 exits)
  "reassign",           // Reassign
  "fullscreen-edit",    // Fullscreen edit
  "recording.stop",     // Stop recording
  "thread.mutate",      // Create / rename / delete thread (#460)
  /**
   * Land output as artifact (#728 round 16 P10): explicit capability flag so UI hides the
   * button whenever server-side `land-as-artifact.ts` would reject. Also included in
   * `PERSONAL_THREAD_CAPABILITIES` since 2026-08-21 (draft-only for personal threads).
   */
  "artifact.land",
] as const;

/** Read capabilities (subset returned to observers). */
export const CHAT_READ_CAPABILITIES = [
  "thread.read",
  "artifact.readonly",
] as const;

export interface MessageFacts {
  readonly id: string;
  readonly rawTranscript: boolean;
  /** `null` = inherits the thread's visibility scope. */
  readonly visibilityScope: ChatVisibilityScope | null;
}

/**
 * Server-side message filter for observers (decides whether a message appears in the response
 * JSON at all, not merely UI rendering; verified by `observer-downgrade-server-side.test.ts`).
 */
export function observerMayReadMessage(
  message: MessageFacts,
  thread: ThreadFacts,
): boolean {
  // Raw transcripts are forbidden for observers (matches `read.rawTranscript` in role matrix).
  if (message.rawTranscript) return false;
  // Private messages are forbidden regardless of thread scope (message scope may be stricter).
  const effective = message.visibilityScope ?? thread.visibilityScope;
  return effective !== "member-private" && effective !== "private";
}

/**
 * Workshop-only write capabilities omitted in non-workshop containers (#4615).
 */
const WORKSHOP_ONLY_CAPABILITIES: ReadonlySet<string> = new Set(["reassign", "recording.stop"]);

/**
 * Computes the capability list for a project role and container kind.
 * Observers receive read capabilities only (write flags are omitted, never marked disabled).
 */
export function capabilitiesFor(role: ProjectRole | null, containerKind: ContainerKind = "workshop"): string[] {
  if (role === null) return [];
  if (role === "observer") return [...CHAT_READ_CAPABILITIES];
  const writes: string[] = [];
  for (const cap of CHAT_WRITE_CAPABILITIES) {
    // Members cannot decide approvals (facilitator / groupLead only).
    if (cap === "approval.decide" && role === "member") continue;
    if (containerKind !== "workshop" && WORKSHOP_ONLY_CAPABILITIES.has(cap)) continue;
    writes.push(cap);
  }
  return [...CHAT_READ_CAPABILITIES, ...writes];
}
