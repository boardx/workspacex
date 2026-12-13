import type { ArtifactContinuationContext } from "@repo/contracts/artifacts-steering";
import type { AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { randomUUID } from "node:crypto";
import { chat as C } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import { observerMayReadMessage } from "../../domain/chat/thread-visibility";
// 🔴 #2094: Auto-titling. Rules live in the domain layer (pure functions); the default title literal's single source of truth is `mutate-thread.ts`
// -- hardcoding the default title string again here would declare the same fact in two places, with no alert on drift.
import { deriveThreadTitle } from "../../domain/chat/thread-title";
// 2026-08-27: Auto-titling layered with model summarization; see `generate-thread-title.ts` header comment.
import type { GenerateThreadTitleDeps } from "./generate-thread-title";
import { generateThreadTitle } from "./generate-thread-title";
import {
  buildTitleEvidence, isLowInformation, planTitleRefresh, shouldReplaceTitle,
} from "../../domain/chat/thread-title-algorithm";
import type { ResolveVisibilityDeps } from "./resolve-visibility";
import { resolveVisibility } from "./resolve-visibility";
import type {
  AcceptedHumanMessage, ChatMessageCommandRepository, EnabledSkillVersionReader, MessagePageRow,
  PublishedAgentReader, PublishedAgentSnapshot, ThreadMountedSkillReader,
} from "./message-command-ports";
import { AttachmentNotPendingError, prepareAidtMessageSelector, sameAcceptedMessagePayload } from "./message-command-ports";
import { AidtContextError } from "../aidt-run-context/errors";
import { discloseDecided, isDisclosed } from "../security/permission-filter";

export class MessageThreadNotVisibleError extends Error {}
export class MessageNoWriteRoleError extends Error {}
export class MessageThreadArchivedError extends Error {}
export class AgentNotPublishedError extends Error {}
export class AgentSkillScopeViolationError extends Error {}
export class MessageIdempotencyConflictError extends Error {}
export class InvalidMessageCursorError extends Error {}
/** #946 · V9-a F151: `attachmentIds` contains an id that does not belong to this thread, is already attached, or does not exist. → Controller maps to 422. */
export class MessageAttachmentNotPendingError extends Error {}

interface Deps extends ResolveVisibilityDeps, GenerateThreadTitleDeps {
  readonly commands: ChatMessageCommandRepository;
  readonly publishedAgents: PublishedAgentReader;
  /**
   * #1559 -- Read port for thread-level temporary mounts (F65) entering the run snapshot.
   *
   * ⚠ **Required, not optional.** This repo has allowed optional cross-cutting dependencies
   *   so existing composition roots do not all have to change (`files` / `contextSnapshots` /
   *   `toolTrace` in `execute-run.ts`), but this one deliberately avoids that: optional means
   *   "a composition root forgets to inject it ⇒ mounts silently fail to take effect",
   *   which is **verbatim #1559 itself** (mounts were recorded and displayed, never entered any
   *   run, and not a single test in the repo went red). Making it required causes any missing
   *   injection to fail at compile time.
   */
  readonly threadMounts: ThreadMountedSkillReader;
  /**
   * #2514 -- Read port for "all enabled skills" loaded by default for an agent. **Required** like `threadMounts`,
   * for the same reason: optional means a composition root forgets to inject it ⇒ default loading silently fails with no red test.
   */
  readonly enabledSkills: EnabledSkillVersionReader;
}

/**
 * #4892 (2026-10-01 human decision): An explicitly selected digital human may only use the exact pins
 * from its published version; empty pins do not fall back to the whole org, and out-of-bounds temporary
 * thread mounts are rejected before creating a run.
 * When no digital human is explicitly selected, continue using the #2514 general assistant resolution (legacy rule):
 *
 *     resolved = (agent pins non-empty ? agent pins : all org-enabled skills) ∪ thread mounts
 *
 * · **Default loading**: When the agent's published version pins no skills (`skill_version_ids = '{}'`),
 *   the run loads the current active versions of all enabled skills in the org (including the platform org),
 *   so users do not pick skills in the composer and the agent gets full capabilities directly.
 * · **Agent-level override, not union**: When the agent pins skills (admin A2 pin, `agent_versions.
 *   skill_version_ids` non-empty), only those pinned skills are used. The decision states "override global list":
 *   stuffing dozens of global skills into the system prompt of a carefully orchestrated agent defeats orchestration.
 * · **Thread mounts remain additive** (still used by `ChatSkillMountPanel` on the legacy `/chat/legacy` track):
 *   semantics are verbatim #1559 -- union, deduplicated, agent/default first, mounts appended after.
 *   When default loading already includes all enabled skills, mounting the same skill is idempotent
 *   (deduplication absorbs it); for a skill-pinned agent, mounting temporarily adds one on top of its pins.
 *
 * Exported **only for unit tests** (`tests/chat/agent-default-skill-loading.test.ts`): the full-stack e2e
 * fixture agent always has empty pins, so the "override" branch cannot be proved in e2e and is pinned separately.
 */
export function resolveRunSkillVersionIds(input: {
  readonly explicitAgent?: boolean;
  readonly agentPinned: readonly string[];
  readonly orgEnabled: readonly string[];
  readonly mounted: readonly string[];
}): readonly string[] {
  if (input.explicitAgent) {
    const allowed = new Set(input.agentPinned);
    if (input.mounted.some(versionId => !allowed.has(versionId))) throw new AgentSkillScopeViolationError("AGENT_SKILL_SCOPE_VIOLATION");
    return [...new Set(input.agentPinned)];
  }
  const base = input.agentPinned.length > 0 ? input.agentPinned : input.orgEnabled;
  // Union/deduplication/ordering semantics live solely in `withThreadMounts` -- this only decides the base set.
  return withThreadMounts({ skillVersionIds: base } as PublishedAgentSnapshot, input.mounted).skillVersionIds;
}

/**
 * #1559 -- Skill versions to run = **agent version's own pins ∪ active temporary mounts on this thread**.
 *
 * · **Union, not override**: UC-3.3 is "temporarily add/remove within a session"; `unmountSkillFromThread`
 *   only revokes the entry it added (sets `removedAt`) and never removes the agent's own skills.
 *   Override semantics would strip all of the agent's capabilities when temporarily adding one skill.
 * · **Deduplicate, keeping first occurrence in place**: If the same version is both pinned by the agent
 *   and mounted on the thread, skipping deduplication puts the same `SKILL.md` body in the system prompt
 *   twice (`buildSystemPrompt` concatenates in snapshot order without deduplicating by design: ordering
 *   and duplicates are governed by the snapshot). Deduplication belongs here because union is a set operation;
 *   deduplicating in `buildSystemPrompt` would also alter duplicate pins on the agent version itself.
 * · **Order: agent pins first, thread mounts appended after**. Ordering is a semantic property of
 *   `skillVersionIds` (see `buildSystemPrompt` header in `execute-run.ts`: system prompt is assembled in
 *   snapshot order; sorting, deduplicating, or re-reading in DB order silently drops pinned semantics).
 *   Temporary mounts add on top of existing capabilities, so they are appended.
 * · **Snapshotted into the run, not read live during execution**: D-30 "references must point to immutable
 *   snapshots". Mount rows already pin `version_id` (migration `20260805170000` :27-29); this also pins
 *   "which mounts were active for this run" into `agent_runs`, preventing mid-flight mounts/unmounts from
 *   altering an in-progress run without an audit trail.
 *
 * ⚠ Exported **only for unit tests** (`tests/chat/thread-mount-run-snapshot-union.test.ts`).
 *   These four semantics (union/dedup/order/snapshot) are the entire feature, and the e2e fixture
 *   agent happens to have empty pins -- so ordering and deduplication cannot be proved on that chain.
 *   Leaving them to "obvious by reading code" is a recurring failure mode in this repo, so they are pinned here.
 */
export function withThreadMounts(
  snapshot: PublishedAgentSnapshot,
  mountedVersionIds: readonly string[],
): PublishedAgentSnapshot {
  return {
    ...snapshot,
    skillVersionIds: [...new Set([...snapshot.skillVersionIds, ...mountedVersionIds])],
  };
}

async function authorize(deps: Deps, input: { userId: string; orgId: OrgId; threadId: string }) {
  const facts = await deps.chat.findThreadFacts(input.orgId, input.threadId);
  if (facts === null) throw new MessageThreadNotVisibleError();
  const outcome = await resolveVisibility(deps, { ...input, projectId: facts.projectId });
  if (outcome.kind !== "allow") throw new MessageThreadNotVisibleError();
  return outcome;
}

export async function acceptHumanMessage(
  deps: Deps,
  input: {
    userId: string; orgId: OrgId; threadId: string; clientMessageId: string;
    text: string; agentId: string;
    aidtContext?: AidtContextSelector;
    /** Legacy selection provenance; scope is always derived from the trusted published catalog. */
    explicitAgent?: boolean;
    /** Server-owned product action, never accepted from the public message body.
     * May narrow the trusted general-agent pool; never adds a skill or overrides role pins. */
    requestedSkillVersionId?: string;
    /** #946 · V9-a F151: Uploaded pending attachment ids to attach to this message (optional). */
    attachmentIds?: readonly string[];
      artifactContinuation?: ArtifactContinuationContext;
      queuedMessageId?: string;
      /** issue #3405 -- Source run id carried into the next turn; see `ChatMessageCommandRepository.accept`. */
      carriedOverFromRunId?: string;
    /**
     * Hook invoked **after** the message + queued run are persisted and **before** auto-titling --
     * callers `kick` the executor here (see `autoTitleFromFirstMessage` header "2026-09-02 update" below).
     * Invoked once on new acceptance, then followed by a bounded wake-up after auto-titling finishes
     * (#3278: row locks from titling can cause `SKIP LOCKED` claims to skip this thread); callers must keep
     * `kick` idempotent. Standard Chat idempotent hits (retries with the same `clientMessageId`) also call it
     * (see the `if (existing)` branch comment below -- if the first request persisted but its kick was lost,
     * this is the only path to rescue a stuck queued run; `kick` is a no-op for running/completed runs).
     * AIDT idempotent hits only reattach to the original run without re-kicking. Idempotent hits never re-title.
     */
    onAccepted?: () => void;
  },
): Promise<AcceptedHumanMessage> {
  const visibility = await authorize(deps, input);
  if (visibility.actor.projectRole === "observer") throw new MessageNoWriteRoleError();
  if (visibility.thread.archived) throw new MessageThreadArchivedError();
  const aidt = prepareAidtMessageSelector(input.aidtContext);

  const key = {
    projectId: visibility.thread.projectId, threadId: input.threadId,
    actorId: input.userId, clientMessageId: input.clientMessageId,
  };
  const guardedExisting = await deps.commands.findAccepted(input.orgId, key);
  const disclosedExisting = discloseDecided(guardedExisting, visibility.base);
  if (!isDisclosed(disclosedExisting)) throw new MessageThreadNotVisibleError();
  const existing = disclosedExisting.payload;
  if (existing) {
    if (!sameAcceptedMessagePayload(existing, {
      text: input.text, selectedAgentId: input.agentId, aidtSelectorHash: aidt?.hash, attachmentIds: input.attachmentIds,
    })) {
      if (aidt || existing.aidtSelectorHash != null) throw new AidtContextError("AIDT_CONTEXT_CONFLICT");
      throw new MessageIdempotencyConflictError();
    }
    // 2026-09-02 fix (regression caught in independent review): idempotent hits must also kick. The header note
    // "only invoke on genuine new acceptance" referred to titling -- titling should only run once, and indeed does not run here.
    // However, `onAccepted` is now the **sole** carrier of `kick`, and the contract for `queued` runs is that
    // "the next message's kick rescues it" (see `reclaimStaleRunning` header in `ports.ts`): if the first request persisted
    // but `kick` was lost/failed (process died between persist and kick), the old version relied on the caller
    // unconditionally kicking after `accept` -- this return branch bypassed the new version's sole kick call site,
    // so retries with the same `clientMessageId` could no longer rescue a stuck queued run.
    // `kick` itself is idempotent and simply triggers `AgentRunExecutor.tick()` (`claimQueued` only picks rows
    // with `status='queued'`, so this tick is a no-op if the run is already running or completed); calling it
    // here has no side effects and only recovers a potentially lost kick.
    // Ordinary queued-run recovery keeps its established wake-up. An AIDT replay
    // only reattaches to the already accepted immutable run; it never dispatches again.
    if (!aidt) input.onAccepted?.();
    // #2693 -- stamped explicitly here, not by the repository: this `if (existing)` branch
    // IS the definition of "reused" (`acceptHumanMessage`'s idempotency guard handed back an
    // already-accepted call's run instead of creating one). See `AcceptedHumanMessage.reused`'s
    // own doc for why `agui-bridge.ts` needs this.
    return { ...existing, reused: true };
  }

  const requesterTeamId = visibility.base.orgLayer?.teamId ?? null;
  const agentSnapshot = await deps.publishedAgents.resolvePublished(input.orgId, input.agentId, input.userId);
  if (agentSnapshot === null) throw new AgentNotPublishedError();
  // Only persisted server catalog identity can grant the general skill pool.
  const explicitAgent = agentSnapshot.skillScope !== "general";

  // #1559: Read mounts **after authorization and before writing the run** -- `authorize` already completed above,
  // and this reads mounts for the same thread, introducing no second unauthorized data-access surface.
  const guardedMounts = await deps.threadMounts.activeMountedSkillVersionIds(input.orgId, {
    projectId: visibility.thread.projectId, threadId: input.threadId, requesterTeamId,
  });
  const disclosedMounts = discloseDecided(guardedMounts, visibility.base);
  if (!isDisclosed(disclosedMounts)) throw new MessageThreadNotVisibleError();
  // #2514: Only fetch the global list when the agent pins no skills; pinned skills override it, skipping this read.
  let orgEnabled: readonly string[] = [];
  if (!explicitAgent && agentSnapshot.skillVersionIds.length === 0) {
    const guardedEnabled = await deps.enabledSkills.currentEnabledSkillVersionIds(input.orgId, {
      projectId: visibility.thread.projectId, threadId: input.threadId, requesterTeamId,
    });
    const disclosedEnabled = discloseDecided(guardedEnabled, visibility.base);
    if (!isDisclosed(disclosedEnabled)) throw new MessageThreadNotVisibleError();
    orgEnabled = disclosedEnabled.payload;
  }
  let snapshot: PublishedAgentSnapshot = {
    ...agentSnapshot,
    skillScope: !explicitAgent ? "general" : "agent_pins",
    skillVersionIds: resolveRunSkillVersionIds({
      explicitAgent,
      agentPinned: agentSnapshot.skillVersionIds,
      orgEnabled,
      mounted: disclosedMounts.payload,
    }),
  };
  if (input.requestedSkillVersionId !== undefined) {
    if (explicitAgent || !snapshot.skillVersionIds.includes(input.requestedSkillVersionId)) throw new AgentSkillScopeViolationError();
    snapshot = { ...snapshot, skillVersionIds: [input.requestedSkillVersionId] };
  }
  // Pass deduplicated ids to the repository: within the same transaction it sets `message_id` and rolls back if updated count !== deduplicated count.
  const attachmentIds = input.attachmentIds && input.attachmentIds.length > 0
    ? [...new Set(input.attachmentIds)]
    : undefined;
  let guardedOutcome;
  try {
    guardedOutcome = await deps.commands.accept(input.orgId, {
      ...key,
      text: input.text,
      selectedAgentId: input.agentId,
      messageId: randomUUID(),
      runId: randomUUID(),
      snapshot,
      ...(aidt ? { aidtContext: aidt.selector } : {}),
      attachmentIds,
      artifactContinuation: input.artifactContinuation,
      queuedMessageId: input.queuedMessageId,
      carriedOverFromRunId: input.carriedOverFromRunId,
    });
  } catch (e) {
    // Repository rolled back the transaction due to invalid attachments -- no message was written. Convert to use-case error for controller 422 mapping.
    if (e instanceof AttachmentNotPendingError) throw new MessageAttachmentNotPendingError();
    throw e;
  }
  const disclosedOutcome = discloseDecided(guardedOutcome, visibility.base);
  if (!isDisclosed(disclosedOutcome)) throw new MessageThreadNotVisibleError();
  const outcome = disclosedOutcome.payload;
  if (outcome.kind === "conflict") {
    if (aidt) throw new AidtContextError("AIDT_CONTEXT_CONFLICT");
    throw new MessageIdempotencyConflictError();
  }
  // Both requests may miss the optimistic read. The transaction is authoritative:
  // do not rename or issue the fresh-run pair of wake-ups when another request won.
  if (outcome.kind === "replay") {
    if (!aidt) input.onAccepted?.();
    return { ...outcome.accepted, reused: true };
  }

  // Run is already queued -- wake the executor first, then auto-title. Titling waits up to THREAD_TITLE_TIMEOUT_MS;
  // placing it before kick would delay the model reply by that long (see `autoTitleFromFirstMessage` header).
  input.onAccepted?.();

  await autoTitleFromFirstMessage(deps, {
    orgId: input.orgId,
    threadId: input.threadId,
    text: input.text,
  });
  // #3278: the initial claim may skip the thread row while automatic naming holds
  // its UPDATE lock. Once naming has settled (including its handled failures), give
  // that queued run one bounded wake-up. Claim's row lock/status guard prevents a
  // second execution if the first kick already claimed it; no polling is introduced.
  input.onAccepted?.();

  // #2693 -- explicit `false` (not just "field omitted"): a genuinely fresh accept, mirrors
  // the `reused: true` stamped on the idempotent-hit branch above.
  return { ...outcome.accepted, reused: false };
}

/**
 * 🔴 #2094 / 2026-09-16 session-level titling: **auto-titling** -- human decision implemented (ref #2068).
 * Naming rules and "why truncate instead of model summary" live in `domain/chat/thread-title.ts` header;
 * this comment only explains **why it hooks in on this line**.
 *
 * ## Why inside `acceptHumanMessage` instead of elsewhere
 *
 * This is the **single entry point** for human messages entering chat: both REST
 * `POST /chat/threads/:id/messages` (`chat.controller.ts`) and CopilotKit v2's `runAguiBridgeTurn`
 * (`agent-run/agui-bridge.ts`) go through it. Hooking here gives both tracks the same behavior automatically;
 * hooking on either track alone would force duplicating the rule -- the exact shape of five prior drifts in this repo.
 *
 * ## Why **after** writing, and why failures do not roll back the message
 *
 * Persist the message first, then title. Reversing this would leave a thread with a task title and zero
 * messages if the write failed -- more confusing than keeping the default title.
 *
 * Titling failures **do not throw**: the user's message is already persisted, so turning success into 500
 * over a title would negate a substantive write for a decorative failure. On failure, the title stays
 * at the default -- the exact pre-issue behavior, never worse.
 *
 * ## Idempotent retries do not re-title
 *
 * Idempotent hits return early at `if (existing)` above and never reach here. Even if reached,
 * `autoTitleThread`'s `auto_title_stage < $stage` guard matches 0 rows.
 *
 * Both one-click project threads and personal threads can be auto-titled. Explicitly named threads have
 * `title_source = 'user'` and are never overwritten by automatic summarization.
 *
 * ## 2026-08-27 update: Try model first, fall back to truncation on failure
 *
 * See `generate-thread-title.ts` header -- `deriveThreadTitle` is unchanged and remains the sole fallback
 * on failure/timeout; this only adds a "try the model first" step.
 *
 * ## 2026-09-02 update: Titling no longer blocks every message's reply
 *
 * Real user testing showed "even the simplest message takes forever". One root cause was here: the
 * "try the model first" step ran on **every message** (not just the first) and was awaited serially
 * **before** the caller kicked the executor -- adding a wasted titling round-trip before every reply
 * (reliably hitting the full `THREAD_TITLE_TIMEOUT_MS` = 3s when the titling model was slow/unsupported).
 * Only the first message's result was ever used; the rest were discarded by `autoTitleThreadIfDefault`'s
 * `WHERE title = $defaultTitle`. Two fixes:
 *   1. **Kick before titling**: `acceptHumanMessage` calls `onAccepted` immediately after persisting the run
 *      (where the caller kicks the executor), so titling runs in parallel with the actual reply.
 *   2. **Skip model when title is no longer default**: check thread state first so non-first messages make
 *      zero model round-trips.
 * Still `await`ed rather than fire-and-forget: the title is settled when REST 202 returns, avoiding a
 * flicker from the default title to the model title seconds later (assertion (3) in `generate-thread-title.test.ts`).
 *
 * ## 2026-09-16 update: From "first-message titling" to **session-level titling**
 *
 * Real screenshots showed a sidebar full of greetings/generic openers -- each faithfully summarized the
 * first message, yet none helped identify the session. The sampling timing was wrong, not the model or truncation.
 * All three decisions are pushed down to `domain/chat/thread-title-algorithm.ts` (pure functions with verbatim unit tests):
 * `planTitleRefresh` (when to compute: fixed ladder at 1/4/12 human messages, at most 3 model calls per thread),
 * `buildTitleEvidence` (what to feed: fixed-length session digest, not the entire transcript),
 * `shouldReplaceTitle` (whether to commit: information-gain gate preventing sidebar title jitter).
 * **This function only wires them together** and repeats zero rules; under concurrency, "write once,
 * no regression, never overwrite manual renames" is still enforced by `autoTitleThread`'s UPDATE (see `ports.ts`).
 */
async function autoTitleFromFirstMessage(
  deps: Deps,
  input: { readonly orgId: OrgId; readonly threadId: string; readonly text: string },
): Promise<void> {
  let state: Awaited<ReturnType<typeof deps.chat.readThreadTitleState>>;
  try {
    state = await deps.chat.readThreadTitleState(input.orgId, input.threadId);
  } catch {
    return; // See below: the message is already persisted, so no failure in the titling chain should fail the request.
  }
  if (state === null) return;

  const plan = planTitleRefresh({
    source: state.source,
    stage: state.stage,
    humanMessageCount: state.humanMessageCount,
  });
  if (!plan.refresh) return; // Vast majority of messages take this path: zero model round-trips.

  // Stage 1 uses the just-persisted message itself -- no DB re-read needed, preserving #2094's
  // "first-message titling" path verbatim. Stage 2+ fetches the session digest.
  let evidence: string | null;
  if (plan.stage <= 1) {
    // Control markers (e.g. `[start_workflow:W029]`) are not topics: strip them before judging informativeness or calling the model.
    const topic = C.stripControlMarkers(input.text);
    evidence = topic === "" || isLowInformation(topic) ? null : topic;
  } else {
    try {
      const rows = await deps.chat.readTitleEvidence(input.orgId, input.threadId, plan.recentHumanLimit);
      evidence = buildTitleEvidence(rows, plan.recentHumanLimit);
    } catch {
      evidence = null;
    }
  }
  // Pure greeting/blank input ⇒ no usable signal (the model cannot invent one). **Do not consume this stage**:
  // keep the current title and retry at the next stage -- this is how greeting-opened sessions get recovered later.
  if (evidence === null) return;

  const modelTitle = await generateThreadTitle(deps, { evidence, stage: plan.stage }).catch(() => null);
  // When the model is unavailable, the only fallback remains `deriveThreadTitle` (#2094 truncation), and only on stage 1:
  // stage 2+ material is a prefixed digest whose truncated head would produce a worse title than the current one.
  const title = modelTitle ?? (plan.stage <= 1 ? deriveThreadTitle(input.text) : null);
  if (!shouldReplaceTitle(state.title, title, state.source)) return;

  try {
    await deps.chat.autoTitleThread(input.orgId, input.threadId, title as string, plan.stage);
  } catch {
    // See above: the message is already persisted, so titling failures must not fail the request.
  }
}

// Single source of truth for cursor encoding is `encodeMessageCursor` in `packages/contracts/src/chat.ts` -- see its
// header comment (root cause of issue #728 group D round 2 H3 blocking regression): the frontend "soft re-read"
// catch-up cursor and this pagination cursor must be byte-identical; this file no longer maintains a second copy.
const encodeCursor = C.encodeMessageCursor;

function decodeCursor(value: string | undefined): { createdAt: string; messageId: string } | null {
  if (value === undefined || value === "") return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2 ||
        typeof parsed[0] !== "string" || Number.isNaN(Date.parse(parsed[0])) ||
        typeof parsed[1] !== "string" || parsed[1] === "") {
      throw new Error("invalid");
    }
    return { createdAt: new Date(parsed[0]).toISOString(), messageId: parsed[1] };
  } catch {
    throw new InvalidMessageCursorError();
  }
}

export async function listMessagePage(
  deps: Deps,
  input: { userId: string; orgId: OrgId; threadId: string; cursor?: string; limit?: number },
) {
  const visibility = await authorize(deps, input);
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const guardedPage = await deps.commands.page(input.orgId, {
    projectId: visibility.thread.projectId, threadId: input.threadId,
    after: decodeCursor(input.cursor), limit,
  });
  const disclosedPage = discloseDecided(guardedPage, visibility.base);
  if (!isDisclosed(disclosedPage)) throw new MessageThreadNotVisibleError();
  const page = disclosedPage.payload;
  const rows = visibility.actor.projectRole === "observer"
    ? page.rows.filter((row) => observerMayReadMessage({
      id: row.id, rawTranscript: row.rawTranscript,
      visibilityScope: row.visibilityScope as typeof visibility.thread.visibilityScope | null,
    }, visibility.thread))
    : page.rows;
  // #946 · V9-a F151: Attachment projection. Only fetch attachments for **visible** row ids (skipping messages
  // filtered out for observers) in a single batch query to avoid N+1. Messages without attachments omit `attachments` (optional in contract).
  const attachments = await deps.commands.attachmentsByMessage(input.orgId, rows.map((r) => r.id));
  return {
    messages: rows.map((row) => {
      const atts = attachments.get(row.id);
      return {
        id: row.id,
        authorKind: row.authorKind,
        authorId: row.authorId,
        agentId: row.agentId,
        text: row.text,
        clientMessageId: row.clientMessageId,
        agentRunId: row.agentRunId,
        replyToMessageId: row.replyToMessageId,
        createdAt: row.createdAt,
        ...(atts && atts.length > 0 ? { attachments: atts } : {}),
      };
    }),
    ...(page.privacyEpoch === undefined ? {} : { privacyEpoch: page.privacyEpoch, privacyWatermark: page.privacyWatermark }),
    nextCursor: page.hasMore && page.rows.length > 0 ? encodeCursor(page.rows.at(-1)!) : null,
  };
}
