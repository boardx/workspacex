/**
 * `mutateThread` -- Create / rename / delete a thread (F109, uc-8-1 UC-5).
 *
 * ## Concurrency is not optional (V7 / E2)
 *
 * Both rename and delete carry `expectedVersion`. Mismatch => `VERSION_CHANGED`, **never silently overwrite**.
 * Implemented via `UPDATE ... WHERE version = $expected` -- not "SELECT to compare, then UPDATE":
 * the latter leaves a window between the two statements, and that window is exactly what this rule closes.
 *
 * ## Deletion is a traceable action, so `impactScope` is not decorative
 *
 * The contract requires delete to return the impact scope. Here we provide the **actual count**
 * (how many messages in this thread disappear with it), read **before** deletion -- counting after
 * deletion would always yield 0, and an impact scope that always reports "0 affected" is worse
 * than no impact scope at all: it looks like it has been verified.
 *
 * ## Audit event type codes for chat -- **ADR-101 (Proposed, pending human ratification)**
 *
 * ### What this used to look like
 *
 * The first version of this file recorded all three thread actions as `human-edited` (constant
 * `CHAT_LIFECYCLE_AUDIT_TYPE`, flagged in the header as "known semantic mismatch, not a typo")
 * because `provenance.ProvenanceEventType` was a closed enum with no entry for "thread created/
 * renamed/deleted", and `target.kind` had no `thread`.
 * That was the exact gap registered in `chat` contract `KNOWN_CONTRACT_GAPS.C_CHAT_5`.
 *
 * **This history is intentionally preserved**: ADR-101 has status **Proposed** and may be **rejected**
 * by a human. The rollback steps upon rejection are documented in the ADR's "If rejected" section --
 * items 1 and 2 revert both enums, at which point this file must revert to the placeholder.
 * Erasing this history would force whoever rolls it back to re-derive why it was written that way.
 *
 * ### Now
 *
 * ADR-101 filled both closed enums at once (`ProvenanceEventType` + the newly extracted
 * `ProvenanceTargetKind`), adding the exact three members and one target kind reported by this file
 * for F109. **Names were copied verbatim**, so they should work directly here -- if they don't,
 * something was miscopied, which is a discoverable error.
 *
 * ### 🔴 Still undecided: target dimension (ADR-101 Decision B)
 *
 * `target` is currently `{kind:"thread", id: threadId}`, following the rule in `record-audit.ts`'s
 * header: "**target is whatever the acceptance criteria say you search by**" -- uc-8-1 R7's search
 * surface is "actor / time / **object** / outcome", and the object is the thread.
 *
 * Consequently `projectId` has to go into `detail`. ⚠ **This is temporary, not a conclusion**:
 * ADR-101 Decision B states verbatim that while undecided, F109 / F117 / F80 must still put the id
 * in `detail` temporarily and reference this ADR rather than re-explaining it individually. =>
 * This is that reference, without repeating the three-way trade-off analysis.
 *
 * Its **concrete cost** right now: `chat.queryChatAuditEvents` has path
 * `/chat/projects/:projectId/audit-events` (listed by project), while `queryProvenance` only filters
 * by `(targetKind, targetId)` => "list all chat audit events under this project" **has no filterable
 * column**. F109 does not implement that port, so it did not block this feature; whoever implements
 * it will hit this first.
 */
import { ATTACHMENT_DRAFT_REASON } from "@repo/contracts/chat";
import type { OrgId } from "../../domain/org-id";
import type { ProvenanceWriter } from "../provenance/ports";
import type { ProvenanceEventKind } from "../provenance/ports";
import type { IdFactory } from "../artifact/ports";
import type { ChatRepository } from "./ports";
import { resolveChatProjectLayer, resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { NON_WORKSHOP_CHAT_SCOPES, nonWorkshopChatScope, type ChatVisibilityScope as ThreadVisibilityScope } from "../../domain/chat/thread-visibility";
import { ThreadNotVisibleError } from "./get-thread";

/**
 * Three actions -> three event types. **The single mapping in the entire repo** -- do not define
 * ad-hoc copies at call sites.
 *
 * ⚠ **Kept separate rather than merged into one `thread-changed` + `detail.op`** (ADR-101 Decision A verbatim):
 *   Merging would mean "query all deletions" requires parsing jsonb, and `queryProvenance`'s filter
 *   surface has no such capability -- that query does not exist at the contract layer. Yet uc-8-1 R7
 *   specifically requires deletions to be traceable.
 *
 * `satisfies` instead of a type annotation: an annotation would widen values to the entire enum,
 * whereas we specifically want "missing an op fails to compile" -- exhaustiveness of `Record<Op, ...>`
 * is half the reason this mapping exists.
 */
const CHAT_LIFECYCLE_AUDIT_TYPE = {
  create: "thread-created",
  rename: "thread-renamed",
  delete: "thread-deleted",
  /**
   * 2026-09-03 (F109 follow-up, ad-hoc; see `packages/contracts/src/provenance.ts`
   * `thread-pinned`/`thread-unpinned` header comment) -- in the same mapping table as the other three,
   * not "pinning is lightweight so let's open a separate path".
   */
  pin: "thread-pinned",
  unpin: "thread-unpinned",
  /** Project Hub R5: sharing = changing visibility scope. Same mapping table. */
  setVisibility: "thread-visibility-changed",
} as const satisfies Record<MutateThreadInput["op"], ProvenanceEventKind>;

/**
 * Unauthorized attempts must also be audited (V8).
 * ⚠ This entry **never** belonged to the gap above: `unauthorized-attempt` was always semantically
 *   accurate, and ADR-101 explicitly notes "F80 / F109's 'denied attempt' already has the right
 *   semantics with it" -- left untouched.
 */
const CHAT_REFUSAL_AUDIT_TYPE: ProvenanceEventKind = "unauthorized-attempt";

export class NoWriteRoleError extends Error {
  constructor() {
    super("no_write_role");
  }
}
export class VersionChangedError extends Error {
  constructor() {
    super("version_changed");
  }
}
/**
 * Project Hub R5: invalid `setVisibility` input -- not a project thread, or target scope not in
 * `member-private` / `group-shared` / `plenary`. Contract `mutateThread.err` has no dedicated code
 * for it (same handling as `project_id_mismatch`: controller maps to an uncoded 400); do not
 * borrow `TITLE_INVALID`.
 */
export class VisibilityScopeInvalidError extends Error {
  constructor() {
    super("setVisibility rejected: not a project thread, or target scope not in member-private/group-shared/plenary");
    this.name = "VisibilityScopeInvalidError";
  }
}

export class TitleInvalidError extends Error {
  constructor() {
    super("title_invalid");
  }
}
export class ThreadArchivedReadonlyError extends Error {
  constructor() {
    super("thread_archived_readonly");
  }
}

export interface MutateThreadDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly provenance: ProvenanceWriter;
  readonly artifactIds: IdFactory;
}

export interface MutateThreadInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly op: "create" | "rename" | "delete" | "pin" | "unpin" | "setVisibility";
  readonly projectId: string | null;
  readonly threadId: string | null;
  readonly groupId: string | null;
  readonly title: string | null;
  readonly visibilityScope: string | null;
  readonly expectedVersion: number | null;
  readonly reason: string | null;
}

export interface MutateThreadResult {
  readonly threadId: string;
  readonly version: number;
  readonly auditEventId: string;
  readonly impactScope: string | null;
}

/** The **single** place for title validation rules. Empty, whitespace-only, or over-length => `TITLE_INVALID`. */
function normalizeTitle(raw: string | null): string {
  const t = (raw ?? "").trim();
  if (t.length === 0 || t.length > 200) throw new TitleInvalidError();
  return t;
}

/** Auto-default title for personal thread create (blank gets a default name rather than rejection). Content-based auto-naming (from the first message) comes later. */
export const DEFAULT_PERSONAL_THREAD_TITLE = "新对话";

/**
 * Title rule for personal thread **create** -- **intentionally different** from the rename path:
 * blank/whitespace-only = assign default name (one-click creation: users shouldn't have to think
 * of a title first); non-empty still validates length via `normalizeTitle`.
 *
 * ⚠ Why a separate function instead of reusing `normalizeTitle`: `normalizeTitle` throws `TITLE_INVALID`
 *   on empty titles, which is the right semantics for rename (clearing a title is not a valid edit).
 *   Previously create also threw on empty titles, contradicting the personal chat creation form's
 *   placeholder ("Leave blank to auto-name"), which actually returned 422. Here create honors the
 *   placeholder promise by assigning a default name. Rename still goes through `normalizeTitle`.
 */
function titleForPersonalCreate(raw: string | null): string {
  const t = (raw ?? "").trim();
  if (t.length === 0) return DEFAULT_PERSONAL_THREAD_TITLE;
  if (t.length > 200) throw new TitleInvalidError();
  return t;
}

export async function mutateThread(
  deps: MutateThreadDeps,
  input: MutateThreadInput,
): Promise<MutateThreadResult> {
  if (input.op === "create") return createThread(deps, input);
  return mutateExisting(deps, input);
}

async function createThread(
  deps: MutateThreadDeps,
  input: MutateThreadInput,
): Promise<MutateThreadResult> {
  const projectId = input.projectId;
  // 🔴 #594: `projectId === null` is no longer unconditionally rejected -- it now takes a dedicated branch.
  // The project branch (below `if (projectId !== null)`) is **completely untouched**.
  if (projectId === null) return createPersonalThread(deps, input);

  const title = input.title === null ? DEFAULT_PERSONAL_THREAD_TITLE : normalizeTitle(input.title);

  // Observers never have write permission. **Enforced at the API**, not just by hiding buttons (R7 / server-side authz) --
  // and denials are audited too (V8), otherwise repeated probing would be zero-cost.
  // #4615: Project-layer identity via `resolveChatProjectLayer` (= `resolveProjectLayer`) -- general project owners / collaborators can create.
  const layer = await resolveChatProjectLayer(deps.repo, input.userId, projectId, input.orgId);
  const role = layer.role;
  if (role === null || role === "observer") {
    await auditRefusal(deps, input, projectId, "NO_WRITE_ROLE");
    throw new NoWriteRoleError();
  }
  const workshop = (layer.containerKind ?? "workshop") === "workshop";

  const threadId = deps.artifactIds.next("thr");
  await deps.chat.createThread({
    attachmentDraft: isAttachmentDraft(input),
    orgId: input.orgId,
    threadId,
    projectId,
    // Non-workshop containers have no groups: ignore any `groupId` in the request body (same as personal threads).
    groupId: workshop ? input.groupId : null,
    title,
    titleSource: input.title === null ? "default" : "user",
    // The five closed values are enforced by a DB CHECK constraint (migration 0021 `chat_threads_visibility_scope`) --
    // do not duplicate the enum here; a copy would be a second declaration.
    // Non-workshop containers only have two tiers: private / project-shared (`nonWorkshopChatScope`, default = project-shared).
    visibilityScope: workshop ? input.visibilityScope ?? "group-shared" : nonWorkshopChatScope(input.visibilityScope),
    createdBy: input.userId,
  });

  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: CHAT_LIFECYCLE_AUDIT_TYPE.create,
    actorId: input.userId,
    // target = thread, projectId in detail. ⚠ The latter is **temporary**; see file header (ADR-101 Decision B undecided).
    target: { kind: "thread", id: threadId },
    detail: { projectId, title },
  });
  return { threadId, version: 0, auditEventId, impactScope: null };
}

/**
 * 🔴 #594 -- Personal thread creation. **No membership check**: a personal thread does not belong
 * to any project. The answer to "who can create one" is "anyone signed into this organization" --
 * a different gate from the project branch's "must hold a non-observer project role" (the project
 * branch asks "what is your role in this session", while this asks "are you signed in"; these are
 * inherently different criteria, not a missed check).
 *
 * `groupId` is forced to `null`: personal threads have no concept of groups. Even if the caller
 * supplies a `groupId` in the request body (allowed by the contract since it shares the field with
 * the project branch), it is ignored here -- trusting it would attach a foreign key pointing to
 * some project group onto a project-less thread. `chat_threads.group_id` references `groups(id)`,
 * so an unrelated group id would likely hit 23503, but "likely hits FK" is not proof it "can never
 * silently succeed"; we close that path at the application layer.
 *
 * Default visibility reuses `private` (extending its original meaning "research stage: creator only"
 * to also cover "no project: creator only" -- both mean the exact same thing, "readable by creator
 * only", without adding a sixth enum value; see `ChatVisibility` header in
 * `packages/contracts/src/chat.ts` and this bundle's `MIGRATION-IMPACT.md`).
 */
async function createPersonalThread(
  deps: MutateThreadDeps,
  input: MutateThreadInput,
): Promise<MutateThreadResult> {
  // Personal chat creation: blank gets a default name (honoring the "Leave blank to auto-name" placeholder) instead of 422.
  const title = titleForPersonalCreate(input.title);
  const threadId = deps.artifactIds.next("thr");
  await deps.chat.createThread({
    attachmentDraft: isAttachmentDraft(input),
    orgId: input.orgId,
    threadId,
    projectId: null,
    groupId: null,
    title,
    // Only a default name assigned from a blank input counts as "unnamed"; a user-entered title is respected and untouched by auto-naming.
    titleSource: title === DEFAULT_PERSONAL_THREAD_TITLE ? "default" : "user",
    visibilityScope: input.visibilityScope ?? "private",
    createdBy: input.userId,
  });

  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: CHAT_LIFECYCLE_AUDIT_TYPE.create,
    actorId: input.userId,
    target: { kind: "thread", id: threadId },
    detail: { projectId: null, title },
  });
  return { threadId, version: 0, auditEventId, impactScope: null };
}

function isAttachmentDraft(input: MutateThreadInput): boolean {
  return input.reason === ATTACHMENT_DRAFT_REASON && input.visibilityScope === "private"
    && input.title === null && input.groupId === null;
}

async function mutateExisting(
  deps: MutateThreadDeps,
  input: MutateThreadInput,
): Promise<MutateThreadResult> {
  const { threadId, expectedVersion } = input;
  // 🔴 #594: `projectId` removed from the always-reject list -- personal thread rename/delete requests
  // naturally have `projectId === null` (the client has no project to supply and shouldn't be forced to fabricate one).
  // `resolveVisibility` itself knows which branch `null` selects.
  if (threadId === null || expectedVersion === null) {
    throw new ThreadNotVisibleError();
  }

  // The write path's precondition uses the **same** visibility check. Invisible and non-existent share one exit (I-3):
  // if "cannot edit" and "does not exist" gave different answers, the rename endpoint would become an existence oracle.
  //
  // ⚠ Pass `input.projectId` (what the caller claimed), **not** the real `thread.projectId` looked up
  // by `resolveVisibility` -- that is exactly what the mismatch gate checks: if the caller claims
  // "this is a personal thread" (passes null) when the thread actually belongs to a project, gate 1 of
  // `resolveVisibility` rejects it as non-existent rather than "cleverly" substituting the real projectId for the caller.
  const outcome = await resolveVisibility(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: input.projectId,
    threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  // `outcome.thread.projectId` is the **actual** project (or null) this thread belongs to --
  // all audit `detail.projectId` values from here on use it, not `input.projectId`.
  const realProjectId = outcome.thread.projectId;

  // Archived threads are read-only: **all write operations are rejected** (I-15), including rename/delete. Project and personal
  // threads share this rule -- personal threads currently have no archive entry point to set `archived`, but the check
  // must not assume "personal threads are never archived"; that's a future product entry point, not an invariant here.
  if (outcome.thread.archived) {
    await auditRefusal(deps, input, realProjectId, "THREAD_ARCHIVED_READONLY");
    throw new ThreadArchivedReadonlyError();
  }

  // 🔴 #594: Project threads go through the role gate (observer/no role always rejected); personal threads **do not check roles** --
  // the personal branch of `resolveVisibility` already blocked non-creators at `outcome.kind !== "allow"`.
  // Any personal thread request reaching this point is from the creator, who always has write permission on their own thread.
  // This is not a missing role check; personal threads have no concept of "role" --
  // blindly applying the project branch's role check (`actor.projectRole === null => deny`) would reject the creator,
  // because `actor.projectRole` is always `null` for personal threads (hardcoded in `resolvePersonalVisibility`);
  // that means "this dimension does not apply", not "no role".
  if (realProjectId !== null) {
    const role = outcome.actor.projectRole;
    if (role === null || role === "observer") {
      await auditRefusal(deps, input, realProjectId, "NO_WRITE_ROLE");
      throw new NoWriteRoleError();
    }
  }

  if (input.op === "setVisibility") {
    // Project Hub R5: sharing = changing visibility scope. Project threads only; `private` on a personal thread is its definition, not a mutable tier.
    if (realProjectId === null) throw new VisibilityScopeInvalidError();
    const scope = input.visibilityScope as ThreadVisibilityScope | null;
    // #4615: Non-workshop containers only allow two tiers: creator-only (`private`) / project-shared (`plenary`).
    const nonWorkshop = (outcome.actor.containerKind ?? "workshop") !== "workshop";
    const allowedScopes: readonly (string | null)[] = nonWorkshop
      ? NON_WORKSHOP_CHAT_SCOPES
      : ["member-private", "group-shared", "plenary"];
    if (!allowedScopes.includes(scope) || scope === null) {
      throw new VisibilityScopeInvalidError();
    }
    // Who can change it: the creator, or a facilitator of this project. Being able to "see" a thread doesn't mean you can share it wider --
    // a group member setting a group leader's private chat to plenary would expose someone else's thread. Denials are audited too (V8).
    const isCreator = outcome.thread.createdBy === input.userId;
    const isFacilitator = outcome.actor.projectRole === "facilitator";
    if (!isCreator && !isFacilitator) {
      await auditRefusal(deps, input, realProjectId, "NO_WRITE_ROLE");
      throw new NoWriteRoleError();
    }
    const version = await deps.chat.setThreadVisibility(input.orgId, threadId, scope, expectedVersion);
    if (version === null) throw new VersionChangedError();
    const auditEventId = await deps.provenance.append({
      orgId: input.orgId,
      type: CHAT_LIFECYCLE_AUDIT_TYPE.setVisibility,
      actorId: input.userId,
      target: { kind: "thread", id: threadId },
      detail: { projectId: realProjectId, from: outcome.thread.visibilityScope, to: scope, version },
    });
    return { threadId, version, auditEventId, impactScope: null };
  }

  if (input.op === "rename") {
    const title = normalizeTitle(input.title);
    const version = await deps.chat.renameThread(input.orgId, threadId, title, expectedVersion);
    if (version === null) throw new VersionChangedError();
    const auditEventId = await deps.provenance.append({
      orgId: input.orgId,
      type: CHAT_LIFECYCLE_AUDIT_TYPE.rename,
      actorId: input.userId,
      target: { kind: "thread", id: threadId },
      detail: { projectId: realProjectId, title, version },
    });
    return { threadId, version, auditEventId, impactScope: null };
  }

  if (input.op === "pin" || input.op === "unpin") {
    const pinned = input.op === "pin";
    const version = await deps.chat.setThreadPinned(input.orgId, threadId, pinned, expectedVersion);
    if (version === null) throw new VersionChangedError();
    const auditEventId = await deps.provenance.append({
      orgId: input.orgId,
      type: CHAT_LIFECYCLE_AUDIT_TYPE[input.op],
      actorId: input.userId,
      target: { kind: "thread", id: threadId },
      detail: { projectId: realProjectId, pinned, version },
    });
    return { threadId, version, auditEventId, impactScope: null };
  }

  // Read impact scope **before** deletion. See file header.
  const messageCount = await deps.chat.countMessages(input.orgId, threadId);
  const deleted = await deps.chat.deleteThread(input.orgId, threadId, expectedVersion);
  if (deleted === null) throw new VersionChangedError();
  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: CHAT_LIFECYCLE_AUDIT_TYPE.delete,
    actorId: input.userId,
    // The lifecycle removal is audited for both physical deletion and read-only
    // retention. Never claim that retained execution/billing history was erased.
    target: { kind: "thread", id: threadId },
    detail: { projectId: realProjectId, reason: input.reason, messageCount, expectedVersion,
      ...(deleted.retained ? { retention: "agent-history", retainedVersion: deleted.version } : {}) },
  });
  return {
    threadId,
    version: deleted.version ?? expectedVersion,
    auditEventId,
    impactScope: deleted.retained
      ? `${messageCount} 条消息已从活动会话移除；Agent 执行与计量历史保留，会话归档只读`
      : `${messageCount} 条消息随线程删除`,
  };
}

/**
 * Denied write attempts are also audited (uc-8-1 R7 / uc-8-5 V8).
 *
 * ⚠ It **does not swallow exceptions**: if audit writing fails, the denial surfaces as another error rather than "denied without a trace".
 *   "Deniable" and "must leave a trace" are a single atomic action, following the same principle as I-8.
 */
async function auditRefusal(
  deps: MutateThreadDeps,
  input: MutateThreadInput,
  /**
   * 🔴 #594: `string | null`. In denial events for personal threads (currently only the "archived" tier can reach
   * here—personal threads have no role gate, see `mutateExisting`), `projectId` is `null`.
   * ⚠ The `target: {kind:"project", id: projectId}` in the `input.threadId === null` branch is only reachable
   * on a **denied create**, and personal-thread create never calls this function (no denial path,
   * see `createPersonalThread` header comment), so `projectId` is always non-null there in practice—
   * but at the type level it is still `string | null`, so fall back with `String(projectId)` instead of asserting non-null,
   * preventing the next personal-thread denial path from silently crashing here.
   */
  projectId: string | null,
  reason: string,
): Promise<void> {
  await deps.provenance.append({
    orgId: input.orgId,
    type: CHAT_REFUSAL_AUDIT_TYPE,
    actorId: input.userId,
    // A denied create has no thread to point to yet, so fall back to project; rename / delete point to the thread.
    // ⚠ Don't "just point to project for convenience": a denied delete attempt must be queryable alongside the thread's other events,
    //   otherwise "who tried to delete it" and "who deleted it" land on two different audit targets.
    target:
      input.threadId === null
        ? ({ kind: "project", id: projectId ?? `personal:${input.userId}` } as const)
        : ({ kind: "thread", id: input.threadId } as const),
    detail: { chatOp: input.op, projectId, reason },
  });
}
