/**
 * `resolveVisibility` -- **mandatory gate before every chat read port, without exception** (chat usecases UC-0).
 *
 * Every path in this bundle that returns chat data must pass through this function first. Its entire
 * purpose is "a single visibility implementation": if file download (UC-6), thread list (UC-4), and
 * thread detail (UC-1) each checked permissions separately, they would eventually diverge after some
 * change, and nobody would be notified on the day they became inconsistent.
 *
 * ## Dependency failures must deny, never fail-open (uc-8-5 V10)
 *
 * When role lookup fails, throws `AuthzUnavailableError`, which `interface` maps to 503.
 * "Allow during retry" turns a database blip into an unauthorized read -- this is the only place
 * in this bundle that denies outright rather than offering a safe retry on dependency failure;
 * getting it backwards is a security incident.
 *
 * ## Denials do not leak existence (I-3)
 *
 * This function distinguishes "not found" from "exists but denied" because audit requires it;
 * **external responses do not distinguish them** -- `interface` maps both to the same 404.
 * Same for `deniedLayer`: it goes into audit and internal decision records, never external responses
 * (matching the contract `resolveVisibility` comment verbatim).
 */
import type { OrgId } from "../../domain/org-id";
import type { PermissionDecision, ProjectLayerInput } from "../../domain/identity/permission-decision";
import {
  chatReadAction,
  decidePersonalThreadRead,
  decideThreadRead,
  type ActorFacts,
  type ChatVisibilityDecision,
  type ThreadFacts,
} from "../../domain/chat/thread-visibility";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import { resolveProjectLayer } from "../identity/project-layer";
import type { ChatRepository } from "./ports";

/** Authorization dependency unavailable. **Deny**, never fail-open and never return an empty decision. */
export class AuthzUnavailableError extends Error {
  constructor() {
    super("authz_unavailable");
  }
}

export interface ResolveVisibilityDeps extends AuthorizeDeps {
  readonly chat: ChatRepository;
}

export interface ResolveVisibilityInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /**
   * 🔴 #594: `null` = caller is reading via the "personal thread" path -- skips all project
   * membership lookups and checks only "are you the creator". **This is not an optional parameter;
   * it is a selector between two distinct decision branches**: see `if (projectId === null)` in
   * `resolveVisibility` below and the long comment above it.
   */
  readonly projectId: string | null;
  readonly threadId: string;
}

/**
 * Internal result. Tri-state rather than boolean:
 * "not found" and "exists but denied" must remain distinguishable in **audit**, and indistinguishable
 * in **responses**. Collapsing to a boolean prematurely gives up the former.
 */
export type VisibilityOutcome =
  | { readonly kind: "not-found"; readonly decisionId: string }
  | {
      readonly kind: "denied";
      readonly decisionId: string;
      readonly decision: ChatVisibilityDecision;
      readonly thread: ThreadFacts;
      readonly actor: ActorFacts;
      /**
       * Base phase-00 decision, **passed through verbatim**.
       * Reading message bodies goes through the guarded read path (`discloseDecided`), which requires
       * this object -- if the caller only got a boolean, it would have to fabricate an `allowed: true`
       * decision, effectively bypassing its own gate.
       */
      readonly base: PermissionDecision;
    }
  | {
      readonly kind: "allow";
      readonly decisionId: string;
      readonly decision: ChatVisibilityDecision;
      readonly thread: ThreadFacts;
      readonly actor: ActorFacts;
      /**
       * Base phase-00 decision, **passed through verbatim**.
       * Reading message bodies goes through the guarded read path (`discloseDecided`), which requires
       * this object -- if the caller only got a boolean, it would have to fabricate an `allowed: true`
       * decision, effectively bypassing its own gate.
       */
      readonly base: PermissionDecision;
    };

/**
 * #4615 (PROP-PROJECT-WORKSPACE-001 §3.3): project-layer identity for chat goes through
 * `resolveProjectLayer` -- the same criterion as `authorize()`. Previously this read
 * `findProjectMembership` directly (workshop rows only), so leads/collaborators of general projects
 * could neither view nor create project chats. Workshop rows remain the hot path (skipping the
 * two-tier lookup when a row exists), so external behavior for workshops is verbatim unchanged.
 * Exported for `list-threads.ts` / `mutate-thread.ts` in the same bundle to avoid duplicating assembly.
 */
export async function resolveChatProjectLayer(
  repo: ResolveVisibilityDeps["repo"],
  userId: string,
  projectId: string,
  orgId: OrgId,
): Promise<ProjectLayerInput> {
  const org = await repo.findOrgMembership(userId, orgId);
  const layer = await resolveProjectLayer(repo, { userId, projectId, orgId, orgRole: org?.orgRole ?? null });
  return { ...layer, containerKind: layer.containerKind ?? "workshop" };
}

export async function resolveVisibility(
  deps: ResolveVisibilityDeps,
  input: ResolveVisibilityInput,
): Promise<VisibilityOutcome> {
  const { repo, ids, chat } = deps;
  const { userId, orgId, projectId, threadId } = input;

  if (projectId === null) return resolvePersonalVisibility(deps, { userId, orgId, threadId });

  let thread: ThreadFacts | null;
  let layer: ProjectLayerInput;
  try {
    [thread, layer] = await Promise.all([
      chat.findThreadFacts(orgId, threadId),
      resolveChatProjectLayer(repo, userId, projectId, orgId),
    ]);
  } catch {
    // Do not swallow: swallowing turns "authz is down" into "authz denied", which are completely different operationally.
    throw new AuthzUnavailableError();
  }

  if (thread === null) {
    // No thread means no object to authorize. Still issue a decisionId: an attempt to read
    // something nonexistent is still an auditable event, especially in ID-scanning scenarios.
    return { kind: "not-found", decisionId: ids.next() };
  }
  // Mismatch gate for the project branch (FF-100, same shape and exit as gate 1 in the personal branch): the project
  // the thread **actually** belongs to must match what the caller claims. Without this line, a member of project B
  // could pass `?projectId=B` and read any all-hands thread of project A -- membership and authorize below both check B,
  // never checking which project owns the thread; `messages.jsonl` would even be materialized into B's file browser.
  // Counter-proof: `thread-project-mismatch.test.ts`.
  if (thread.projectId !== projectId) return { kind: "not-found", decisionId: ids.next() };

  const actor: ActorFacts = {
    userId,
    projectRole: layer.role,
    groupId: layer.groupId,
    containerKind: layer.containerKind ?? "workshop",
  };

  let base;
  try {
    base = await authorize(
      { repo, ids },
      {
        userId,
        orgId,
        projectId,
        // Org-layer scope evaluation is attached to the **project** object: chat threads are not an
        // `acl_bindings` object type, so a thread's org-layer ownership is its project's ownership (enabling team visibility).
        object: { kind: "project", id: projectId },
        action: chatReadAction(thread, actor),
      },
    );
  } catch {
    throw new AuthzUnavailableError();
  }

  const decision = decideThreadRead({ thread, actor, base });
  // `base.allowed` is the phase-00 layer's answer; the final chat-side answer is
  // `decision.allowed`. The guarded read path needs "is this read ultimately allowed", so merge them here --
  // passing only `base` would let someone denied by chat rules still unwrap `Guarded`.
  const merged: PermissionDecision = { ...base, allowed: decision.allowed };
  const outcome = { decisionId: base.decisionId, decision, thread, actor, base: merged } as const;
  return decision.allowed ? { kind: "allow", ...outcome } : { kind: "denied", ...outcome };
}

/**
 * 🔴 #594 -- Personal thread branch. **All risk of this change is concentrated here, and isolating it
 * into its own function is deliberate**: not a single byte of the project branch above was touched,
 * so reviewing this function reviews the entire attack surface without hunting through 400 lines of
 * project-branch logic.
 *
 * ## Gate 1 (mismatch guard) -- single authority, no second gate
 *
 * If the caller passes `projectId: null` but the thread **actually** belongs to a real project
 * (`thread.projectId !== null`) ⇒ **deny** via the same exit as "not found".
 * Without this gate, the personal path would be a shortcut bypassing project ACLs -- an attacker
 * knowing any project thread ID could pass `projectId: null` to skip `findProjectMembership` and
 * fall through to "creator-only" below. Project thread visibility can only be answered by the
 * project branch; the personal branch has no authority to answer for it.
 * Counter-proof: removing only this line turns 2 tests red in `personal-thread-no-project.test.ts` §3②.
 *
 * ## Gate 2 (creator-only) -- intentional **dual** check; both must be removed to fail
 *
 * Direct corollary of I-3: nonexistent threads and threads created by someone else must return the
 * same external 404. This check appears independently in **two** places: the early return
 * `thread.createdBy !== userId` below, and `projectLayerAllowed = actorUserId === thread.createdBy`
 * inside `decidePersonalThreadRead()` (`domain/chat/thread-visibility.ts`).
 *
 * ⚠ **Not an accidental copy, nor two independent security boundaries**: removing either one alone
 *   still denies correctly -- during counter-proof testing, deleting only the early return left
 *   `personal-thread-no-project.test.ts` §3① 15/15 green because `decidePersonalThreadRead`
 *   recomputed the same rule and returned `decision.allowed === false`. **Both must be deleted to
 *   turn red** (verified: 3 failures, see PR body). Keeping this line is **not** because it carries
 *   the security boundary alone, but to short-circuit and save an `authorize()` call -- the single
 *   authoritative rule lives in `decidePersonalThreadRead`. Removing this line alone is not a
 *   regression, but keeping it is faster.
 *
 * ## Why the org layer is still checked
 *
 * Creator identity persists after offboarding (historical data), but "can they still read it now"
 * is a separate question -- matching the project branch's "org layer first" order (`orgPassed` in
 * `decide()`). We reuse the same `authorize()` while **omitting `projectId`** (not passing an empty
 * string): this is the I-11 "no project context" shape already supported by phase-00 `decide()` --
 * `project: null` ⇒ `projectLayer` does not participate, leaving only the org layer. This is not
 * a newly invented authz path, just feeding an already-signed-off function an input it natively supports.
 */
async function resolvePersonalVisibility(
  deps: ResolveVisibilityDeps,
  input: { readonly userId: string; readonly orgId: OrgId; readonly threadId: string },
): Promise<VisibilityOutcome> {
  const { repo, ids, chat } = deps;
  const { userId, orgId, threadId } = input;

  let thread: ThreadFacts | null;
  try {
    thread = await chat.findThreadFacts(orgId, threadId);
  } catch {
    throw new AuthzUnavailableError();
  }

  if (thread === null) return { kind: "not-found", decisionId: ids.next() };
  // Gate 1: this thread actually belongs to a real project -- the personal path cannot answer for it; treat as not found.
  if (thread.projectId !== null) return { kind: "not-found", decisionId: ids.next() };
  // Gate 2: I-3 -- non-creator shares the same exit as "not found". Short-circuits **before** querying the org layer,
  // for the same reason the project branch skips authz when not found: no need to make an extra identity query
  // for a doomed request, and returning early keeps a single criterion for who sees not-found.
  if (thread.createdBy !== userId) return { kind: "not-found", decisionId: ids.next() };

  const actor: ActorFacts = { userId, projectRole: null, groupId: null };

  let base: PermissionDecision;
  try {
    base = await authorize(
      { repo, ids },
      {
        userId,
        orgId,
        // ⚠ Omit `projectId` (rather than explicitly passing `projectId: undefined` --
        //   both behave identically in `authorizeBatch`, but omitting is more truthful: this decision has no
        //   concept of a project). `object` uses a synthetic ID guaranteed to have no bindings, triggering the
        //   default org-wide scope (same precedent as `DEFAULT_SCOPE` in `authorize.ts`), representing no real resource.
        object: { kind: "project", id: `personal:${userId}` },
        action: "read.published",
      },
    );
  } catch {
    throw new AuthzUnavailableError();
  }

  const decision = decidePersonalThreadRead({
    thread, actorUserId: userId, orgLayerAllowed: base.orgLayer.passed,
  });
  const merged: PermissionDecision = { ...base, allowed: decision.allowed };
  const outcome = { decisionId: base.decisionId, decision, thread, actor, base: merged } as const;
  return decision.allowed ? { kind: "allow", ...outcome } : { kind: "denied", ...outcome };
}
