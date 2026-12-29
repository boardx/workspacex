/**
 * Storage ports for chat reads. Defined here and implemented by `infrastructure`.
 *
 * The `findThreadFacts` / `findMessages` split follows the same rationale as F03's
 * `findItemFacts` / `findItemBody`: attributes needed for authorization and the **body** are
 * fetched separately, so body content only enters memory after authorization approves.
 * Fetching the body upfront and relying on every downstream branch to avoid returning it
 * bets "no leakage" on every future edit.
 */
import type { OrgId } from "../../domain/org-id";
import type { MessageFacts, ThreadFacts } from "../../domain/chat/thread-visibility";
import type { AgentPanelAgent } from "../../domain/chat/agent-presence";
import type { Guarded } from "../security/permission-filter";
import type {
  ThreadTitleSource, TitleEvidenceMessage,
} from "../../domain/chat/thread-title-algorithm";

/** Body and author info of a message. **Only fetched after authorization passes**. */
export interface ChatMessageRow extends MessageFacts {
  readonly authorKind: "human" | "agent";
  readonly authorId: string;
  readonly agentId: string | null;
  readonly body: string;
  /**
   * Single source of truth for I-13 (`chat_messages.review_pending` from migration 0029).
   * Both the list badge ("N pending review") and detail badge ("Pending review N") read it exclusively via `messageBadges()`.
   */
  readonly reviewPending: boolean;
  readonly createdAt: string;
}

/** Thread fields used for display only. Authorization does not need them and must not receive them. */
export interface ThreadPresentation {
  readonly phase: "onsite" | "research";
  readonly lastActivityAt: string;
  readonly version: number;
  /**
   * Iteration 13 (design-delta `design-chat-inputs` §2): thread title.
   *
   * Placed **here** rather than in `ThreadFacts` because the title never participates in
   * visibility checks -- adding it to `ThreadFacts` would expose text to the authorization
   * path that it does not need and could accidentally leak in a denial response (I-3: denials
   * must not leak titles). This interface is already defined as "display fields fetched only
   * after authorization passes", and title belongs right here without adding a separate single-column read method.
   */
  readonly title: string;
}

/**
 * Thread row for list views (F109).
 *
 * ⚠ There are **no** badge fields here: badges are computed in one place by `domain/chat/thread-badges.ts` (I-13).
 *   The repository provides **facts** (whether a transcript session is active, whether messages
 *   are pending review), not **conclusions**.
 *   Computing `reviewPendingCount` via SQL aggregation would be faster, but would immediately
 *   create a second computation: the SQL version and `messageBadges()` would inevitably diverge
 *   on which messages count as pending review.
 */
export interface ThreadListRow extends ThreadFacts {
  readonly title: string;
  readonly agentPrivate: boolean;
  readonly lastActivityAt: string;
  readonly version: number;
  /** I-14: **fact** -- a transcript session with `stopped_at IS NULL` exists. Not inferred from timestamps. */
  readonly transcribing: boolean;
  /**
   * 2026-09-03 (F109 follow-up, ad-hoc; see `packages/contracts/src/chat.ts` `ThreadCard.pinned`
   * header) -- direct projection of `chat_threads.pinned`. Project threads and personal threads
   * share the same table and column; today only the personal chat sidebar renders a pin action
   * (`ThreadCardButton`'s `onTogglePin` is an optional prop), while project threads still carry
   * this fact truthfully (the contract's `ThreadCard.pinned` is required -- we must not return
   * a real value for personal threads and fabricate `false` for project threads). Whether UI
   * exposes pinning on project threads is a separate decision outside this scope.
   */
  readonly pinned: boolean;
}

/** Pointer to the thread's `messages.jsonl` (I-16). **Not a second files table** -- see migration 0029 header. */
export interface ThreadFileRecord {
  readonly artifactId: string;
  readonly objectKey: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

export interface NewThreadInput {
  /** Reserved for composer uploads. History starts at the first human message. */
  readonly attachmentDraft?: boolean;
  readonly orgId: OrgId;
  readonly threadId: string;
  /** 🔴 #594: `null` = personal thread, not attached to any project. */
  readonly projectId: string | null;
  readonly groupId: string | null;
  readonly title: string;
  /** User-supplied titles are protected from automatic updates. */
  readonly titleSource: ThreadTitleSource;
  readonly visibilityScope: string;
  readonly createdBy: string;
}

/* ── F110: AI team panel / roster (chat bundle domain.md I-17 / I-18) ─────────────── */

/** Full roster read payload: agent list + roster version for optimistic concurrency. */
export interface AgentRosterState {
  readonly agents: readonly AgentPanelAgent[];
  readonly rosterVersion: number;
}

/**
 * Result of `updateAgentRoster`. **Discriminated union, not boolean + thrown exceptions** --
 * the three rejections (version changed / agent out of scope / agent not found) are three
 * distinct data facts at the repository layer (version check / missing from catalog / row not
 * in roster). The repository only reports facts; `application/chat/update-agent-roster.ts`
 * decides which error type to map each to -- same rationale as `renameThread` returning `null`
 * on version mismatch, except there are three facts to distinguish here.
 */
export type UpdateAgentRosterOutcome =
  | { readonly kind: "ok"; readonly rosterVersion: number; readonly agents: readonly AgentPanelAgent[] }
  | { readonly kind: "version-changed" }
  | { readonly kind: "agent-out-of-scope"; readonly agentId: string }
  | { readonly kind: "agent-not-found"; readonly agentId: string };

export interface ChatRepository {
  /** Source-governed threads cannot create unmanaged Chat exports or public snapshots. */
  sourcePrivacyGoverned?(orgId: OrgId, threadId: string): Promise<boolean>;
  /** Thread attributes required for authorization, excluding body. Returns null if thread does not exist. */
  findThreadFacts(orgId: OrgId, threadId: string): Promise<ThreadFacts | null>;

  /** Display fields. Must only be called **after authorization passes**. */
  findThreadPresentation(orgId: OrgId, threadId: string): Promise<ThreadPresentation | null>;

  /**
   * All messages (with body) for this thread, wrapped in `Guarded`.
   *
   * Not a bare array: `T` cannot be extracted from `Guarded<T>` without presenting a
   * `PermissionDecision` (`discloseDecided`). This turns "forgot to check permissions" from an
   * oversight into a type error -- the exact reason F02's guarded read path exists, and chat
   * bodies are no exception.
   */
  findMessages(orgId: OrgId, threadId: string): Promise<Guarded<ChatMessageRow[]> | null>;

  /**
   * Message count. Uses COUNT rather than loading the list and taking `.length` --
   * the most reliable way to "return count only, not body" is to never load the body at all (I-8).
   */
  countMessages(orgId: OrgId, threadId: string): Promise<number>;

  /* ── F109 ─────────────────────────────────────────────────────────── */

  /**
   * **Candidate** thread rows under a project.
   *
   * ⚠ "Candidate" is key: **no visibility filtering** happens here. Filtering is evaluated
   *   per row via `resolveVisibility`, going through the same gate as `getThread` (I-12's
   *   single-source requirement applies equally to lists).
   *   Adding "only return threads I can see" in SQL would be faster, but would create a second
   *   visibility implementation -- the rule in `pg-chat-repository.ts`'s header has no exception for lists.
   *
   * When `includeArchived === false`, archived threads are omitted (I-15: excluded by default filter).
   */
  listProjectThreads(
    orgId: OrgId,
    projectId: string,
    opts: { includeArchived: boolean },
  ): Promise<readonly ThreadListRow[]>;

  /**
   * 🔴 #594 -- **Candidate** personal thread rows owned by a user (`project_id IS NULL AND
   * created_by = userId`). Same discipline as `listProjectThreads`: **no visibility filtering**;
   * filtering still runs per row through `resolveVisibility` (`application/chat/list-personal-threads.ts`).
   * The `created_by = userId` predicate in WHERE is not "filtering", it is a **performance**
   * narrowing of the candidate set -- personal threads are only visible to their creator anyway,
   * and omitting it would force every list call to authorize every personal thread in the org
   * (correct answer, terrible performance). The actual "can view" decision still lives in
   * `resolveVisibility`, not in this WHERE clause.
   */
  listPersonalThreads(
    orgId: OrgId,
    userId: string,
    opts: ListPersonalThreadsPage,
  ): Promise<readonly ThreadListRow[]>;

  /**
   * 🔴 #2094: status of the **latest** `agent_runs` row per thread -- fact source for
   * `ThreadCard.status` (the derivation itself lives in `threadCardStatus` in
   * `domain/chat/thread-badges.ts`; here we fetch facts only, not conclusions, per I-13).
   *
   * ⚠ **Batched**, not one query per thread. A list page has N threads, so per-thread queries
   *   create an N+1; `list-threads.ts` already has one N+1 from per-thread `findMessages`,
   *   and adding another would make two. The `agent_runs (org_id, thread_id, created_at, id)`
   *   index directly supports `DISTINCT ON (thread_id) … ORDER BY thread_id, created_at DESC, id DESC`.
   *
   * @returns `threadId → status`; threads that have never had a run are **absent from the map** (not `null`).
   */
  latestRunStatusByThread(
    orgId: OrgId,
    threadIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;

  /**
   * 🔴 #2094: **artifact count** per thread -- fact source for `ThreadCard.artifactCount`.
   *
   * ⚠ Drafts (`mode = 'draft'`) **count only for their creator** -- verbatim the same filter
   *   rule as `list-thread-artifacts.ts`. The two places must never disagree:
   *   `tests/chat/thread-card-projection.test.ts` pins them with a value-equality assertion
   *   (`artifactCount === listThreadArtifacts().items.length` for the same thread and user).
   *
   * ⚠ Also **batched**, for the same reason as `latestRunStatusByThread`.
   *
   * @returns `threadId → count`; threads with zero artifacts are **absent from the map** (callers treat as 0).
   */
  countArtifactsByThread(
    orgId: OrgId,
    threadIds: readonly string[],
    viewerId: string,
  ): Promise<ReadonlyMap<string, number>>;

  createThread(input: NewThreadInput): Promise<void>;

  /**
   * 🔴 #2094 / 2026-09-16 session-level title: **auto-title write**.
   *
   * Both "never overwrite a user-edited title" and "stage advances monotonically" are enforced
   * by the **SQL WHERE clause, not caller convention**: callers read state, call the model
   * (up to `THREAD_TITLE_TIMEOUT_MS`), and only then UPDATE -- a window wide enough for the
   * user to rename the thread or another message to write a higher stage.
   *   · `title_source <> 'user'` -- once manually renamed by the user, never overwrite (previously
   *     guarded by `title = 'New Chat'`; once auto-titles can be refined, that condition no longer
   *     distinguishes the two -- see migration `20260916030000`).
   *   · `auto_title_stage < $stage` -- monotonic progression. Under concurrency, a lower stage
   *     matches 0 rows and cannot clobber a higher stage's result.
   *
   * ⚠ `version` still increments -- auto-titling **is** a real mutation. Not incrementing would
   *   let a concurrent manual rename pass optimistic locking with a stale version and silently
   *   overwrite the auto-title.
   * ⚠ **Does not touch `last_activity_at`**: naming is not activity and must not bump the thread
   *   to the top of the list (the triggering message already updated `last_activity_at`).
   *
   * @returns whether the title was actually updated (0 rows = user renamed / higher stage exists / thread not found).
   */
  autoTitleThread(
    orgId: OrgId,
    threadId: string,
    title: string,
    stage: number,
  ): Promise<boolean>;

  /**
   * **Decision input** for auto-titling: who owns the title, current stage, and cumulative human message count.
   *
   * Fetched in one query and passed to `planTitleRefresh` (`domain/chat/thread-title-algorithm.ts`)
   * to decide whether to recompute -- **if not, zero model round-trips are made**. This is not a
   * second "when to title" rule: the real write guard remains in `autoTitleThread`'s UPDATE above;
   * this merely skips calls that are guaranteed to be discarded (same division of labor as the
   * previous `isThreadTitleDefault` + UPDATE).
   *
   * @returns `null` if the thread does not exist (nothing to title).
   */
  readThreadTitleState(
    orgId: OrgId,
    threadId: string,
  ): Promise<{
    readonly title: string;
    readonly source: ThreadTitleSource;
    readonly stage: number;
    readonly humanMessageCount: number;
  } | null>;

  /**
   * **Source material** for auto-titling: returns chronological message bodies used for naming.
   *
   * Fetches a **superset** of the upper bound ("earliest message + several recent messages +
   * earliest assistant reply"); exact selection and budgeting are decided in one place by
   * `buildTitleEvidence` (domain pure function) -- the repository only fetches rows that might
   * be needed without over-fetching, and does not duplicate selection rules.
   */
  readTitleEvidence(
    orgId: OrgId,
    threadId: string,
    recentLimit: number,
  ): Promise<readonly TitleEvidenceMessage[]>;

  /**
   * Rename / delete. Optimistic concurrency: returns `null` on `expectedVersion` mismatch, **never silently overwrites** (V7).
   * Returns the new version number on match.
   */
  renameThread(
    orgId: OrgId,
    threadId: string,
    title: string,
    expectedVersion: number,
  ): Promise<number | null>;

  /** Remove from active conversations. Agent history is retained in an archived read-only
   * thread; history-free threads are physically deleted. Null means version changed. */
  deleteThread(
    orgId: OrgId,
    threadId: string,
    expectedVersion: number,
  ): Promise<{ messageCount: number; retained?: boolean; version?: number } | null>;

  /**
   * Pin / unpin (2026-09-03, F109 follow-up, ad-hoc). Optimistic concurrency: returns `null` on
   * `expectedVersion` mismatch, following the same discipline as `renameThread`/`deleteThread` --
   * pinning is not a second-class write that may silently overwrite because it is "lightweight".
   * Returns the new version number on match.
   */
  setThreadPinned(
    orgId: OrgId,
    threadId: string,
    pinned: boolean,
    expectedVersion: number,
  ): Promise<number | null>;

  /**
   * Change visibility scope (Project Hub R5, sharing). Optimistic concurrency same as
   * `renameThread` / `setThreadPinned`: returns `null` on `expectedVersion` mismatch.
   * **Does not update `last_activity_at`** -- sharing is not "new activity".
   */
  setThreadVisibility(
    orgId: OrgId,
    threadId: string,
    visibilityScope: ThreadFacts["visibilityScope"],
    expectedVersion: number,
  ): Promise<number | null>;

  findThreadFile(orgId: OrgId, threadId: string): Promise<ThreadFileRecord | null>;

  /**
   * Register a thread's `messages.jsonl` pointer. **Primary key is `thread_id`** ⇒ a second
   * registration for the same thread hits the PK (I-16 "exactly one" is enforced by the DB, not an `if` here).
   */
  recordThreadFile(orgId: OrgId, threadId: string, file: ThreadFileRecord): Promise<void>;

  /* ⚠ There are deliberately **no** start/stop methods for transcript sessions here: transcript card
   *   control belongs to F113's `controlTranscriptCard` (already declared in contracts). F109 only **reads** this state.
   *   Adding write methods here would mislead the next F113 implementer into thinking start/stop
   *   already exists, causing them to either duplicate it elsewhere or treat an uncalled method as verified. */

  /* ── F110: AI team panel / roster ─────────────────────────────────────── */

  /**
   * Read a thread's agent roster. Returns `null` if thread does not exist (same "not found" exit
   * as other read ports, folded into `ThreadNotVisibleError` by the caller).
   *
   * ⚠ Returns **all** roster rows across all three presence values -- I-18's two counts are
   *   computed from this list by `agentPanelCounts()` in `domain/chat/agent-presence.ts`.
   *   The repository does not compute counts in SQL (same stance as F109 `listProjectThreads`: return all candidates, decide/count elsewhere).
   */
  findAgentRoster(orgId: OrgId, threadId: string): Promise<AgentRosterState | null>;

  /**
   * Update roster: atomically add a batch and remove a batch.
   *
   * ⚠ **Partial success means full rejection** (verbatim from contract `updateAgentRoster` comment):
   *   the first out-of-scope agent in `add` rolls back the entire call including other already-validated
   *   adds/removes, never producing a "2 added, 1 rejected" half-state -- implemented by running
   *   all checks and writes in a **single transaction**, returning the rejection immediately on
   *   validation failure without executing any INSERT/DELETE/UPDATE.
   */
  updateAgentRoster(
    orgId: OrgId,
    threadId: string,
    add: readonly string[],
    remove: readonly string[],
    expectedRosterVersion: number,
  ): Promise<UpdateAgentRosterOutcome>;

  /* ── F111: Tool call chain & citations (chat bundle domain.md Group D) ───────────────────── */

  /**
   * Thread and project a message belongs to. **Both authorization and queries start here** --
   * `expandToolCallChain` / `locateCitation` only take `messageId` in the contract (no `projectId`/`threadId`),
   * whereas `resolveVisibility` requires both. Returns `null` if the message does not exist.
   */
  findMessageLocation(orgId: OrgId, messageId: string): Promise<MessageLocation | null>;

  /**
   * Persist an assistant message into a thread (design-delta chat-persona-roundtrip G2, confirmed
   * 2026-08-18): `summarizePersonaFromThread` writes the persona mindmap fence into the message
   * stream as an assistant message. Column semantics match `commitWriteback` (agent reply writeback)
   * on the same table and columns: `author_kind='agent'`; `agent_id` is null -- this is not a reply
   * from a published Agent, but output from the persona summary port itself, with `authorId` set to
   * a stable port identifier provided by the caller. `replyToMessageId` = the anchor message that
   * triggered the summary (message-side projection of the same provenance backlink).
   * Authorization is **not here** (same discipline as other write methods on this repo) -- callers
   * have already passed `resolveVisibility`.
   */
  insertAssistantMessage(
    orgId: OrgId,
    input: {
      readonly id: string;
      readonly threadId: string;
      readonly authorId: string;
      readonly body: string;
      readonly replyToMessageId: string | null;
    },
  ): Promise<void>;

  /**
   * Persist one Chat voice mode (realtime digital human) transcription turn as normal messages:
   * user utterance as `author_kind='human'`, digital human utterance as `author_kind='agent'`
   * (`agent_id` = selected published Agent, or null for general assistant). Does not create a run
   * or go through `acceptHumanMessage` (which would queue a text run). Authorization is not here --
   * the caller (`realtime-voice-session.ts`) has already passed `resolveVisibility` and verified write access.
   */
  insertVoiceTranscriptMessage(
    orgId: OrgId,
    input: {
      readonly id: string;
      readonly threadId: string;
      readonly authorKind: "human" | "agent";
      readonly authorId: string;
      readonly agentId: string | null;
      readonly body: string;
    },
  ): Promise<void>;

  /**
   * When a citation anchor has kind `message`, checks whether the referenced message **exists in
   * this organization** (same tenant suffices; no extra visibility check -- I-24 asks "can the
   * original be located", not "can the current requester read it").
   */
  messageExists(orgId: OrgId, messageId: string): Promise<boolean>;

  /** Full record of a citation. Returns `null` if not found. */
  findCitation(orgId: OrgId, citationId: string): Promise<ChatCitationRow | null>;

  /**
   * All citations attached to a message (F114 · uc-8-3). **Shared data source for both `hasSource`
   * and "100% locatable"** -- `landAsArtifact` uses it to compute `citationCount` and locate each
   * citation, rather than adding a separate "count citations" query: two separate queries would
   * inevitably diverge on column names or filter predicates in a future change.
   */
  findCitationsForMessage(orgId: OrgId, messageId: string): Promise<readonly ChatCitationRow[]>;

  /**
   * #4227 -- All citations for a batch of messages (fetched once by `getThread`, avoiding N+1).
   * Tenant-scoped read ordered by `(message_id, idx)`. **Optional**: unimplemented repos (existing
   * test doubles) ⇒ `getThread` returns `citations: []`.
   */
  findCitationsForMessages?(orgId: OrgId, messageIds: readonly string[]): Promise<readonly ChatCitationRow[]>;

  /**
   * Whether the citation's source artifact still exists (`SOURCE_ARTIFACT_DELETED`).
   * Not applicable when `sourceArtifactId` is `null`; callers should not invoke this method then.
   */
  artifactExists(orgId: OrgId, artifactId: string): Promise<boolean>;

  /* ── F112: Approval gate (chat bundle domain.md Group E, uc-8-2) ───────────────────── */

  /** Persist a new approval request, always starting in `paused` (I-27). */
  createApprovalRequest(orgId: OrgId, input: NewApprovalRequestInput): Promise<ApprovalRequestRow>;

  /** Read an approval request. Returns `null` if not found. */
  findApprovalRequest(orgId: OrgId, requestId: string): Promise<ApprovalRequestRow | null>;

  /**
   * Single write entry for state transitions -- `UPDATE ... WHERE status = 'paused'`, with
   * **optimistic concurrency enforced by the database** (I-29: one-way and one-shot). 0 affected
   * rows returns `null`, and the application layer determines whether it was "already terminal"
   * or "expired" and maps to the corresponding external error.
   *
   * ⚠ **approve/decline updates this row's `status` in place; reparam additionally inserts a new
   *   request row** (I-30: the original request's six disclosure fields remain byte-unchanged,
   *   only `status` and `superseded_by_request_id` are updated).
   * All three outcomes share one atomic write; the caller (`decide-approval.ts`) prepares all
   * fields described in `ApprovalDecisionWrite`, and the repository makes no decisions.
   */
  decideApprovalRequest(
    orgId: OrgId,
    requestId: string,
    write: ApprovalDecisionWrite,
  ): Promise<ApprovalRequestRow | null>;

  /** Background task spawned after approval. See migration header: minimal placeholder before 11-task queue lands. */
  createBackgroundTask(orgId: OrgId, input: NewBackgroundTaskInput): Promise<void>;

  findBackgroundTask(orgId: OrgId, taskId: string): Promise<BackgroundTaskRow | null>;
}

/** Data scope entry on an approval card -- same shape as contract `ApprovalDataScope`; repo relays without redefining. */
export interface ApprovalDataScopeRow {
  readonly name: string;
  readonly confidential: boolean;
}

export interface NewApprovalRequestInput {
  readonly id: string;
  readonly threadId: string;
  readonly agentId: string;
  readonly action: string;
  readonly callChain: readonly string[];
  readonly proposedModels: readonly string[];
  readonly dataScope: readonly ApprovalDataScopeRow[];
  readonly estimatedTokens: number;
  readonly expiresAt: string;
}

export type ApprovalRequestStatusRow = "paused" | "approved" | "reparamed" | "declined" | "expired";

export interface ApprovalRequestRow {
  readonly id: string;
  readonly threadId: string;
  readonly agentId: string;
  readonly action: string;
  readonly status: ApprovalRequestStatusRow;
  readonly callChain: readonly string[];
  readonly proposedModels: readonly string[];
  readonly dataScope: readonly ApprovalDataScopeRow[];
  readonly estimatedTokens: number;
  readonly expiresAt: string;
  readonly taskId: string | null;
  readonly supersedesRequestId: string | null;
  readonly supersededByRequestId: string | null;
}

/** Write descriptor for a single state transition -- assembled by `decide-approval.ts`, atomically written by repo. */
export type ApprovalDecisionWrite =
  | { readonly kind: "approve"; readonly decidedBy: string; readonly taskId: string }
  | { readonly kind: "decline"; readonly decidedBy: string }
  | {
      readonly kind: "reparam";
      readonly decidedBy: string;
      readonly newRequest: NewApprovalRequestInput;
    }
  | { readonly kind: "expire" };

export interface NewBackgroundTaskInput {
  readonly taskId: string;
  readonly approvalRequestId: string;
  readonly etaMinutes: number;
}

export type BackgroundTaskStatusRow =
  "queued" | "running" | "needs-input" | "done" | "failed" | "cancelled";

export interface BackgroundTaskRow {
  readonly taskId: string;
  readonly status: BackgroundTaskStatusRow;
  readonly resultMessageId: string | null;
}

export const CHAT_REPOSITORY = Symbol("ChatRepository");

/* ══════════════════ F115: Preset conversations (chat bundle domain.md Group G, uc-8-4) ══════════════════ */

/** Persistence shape of a preset. **Versioned via `chat_presets.version`** -- see migration header
 * for why it does not wire into `artifact_versions` (a known simplification of this feature). */
export interface PresetRecord {
  readonly id: string;
  readonly projectId: string;
  readonly openingPrompt: string;
  readonly skills: readonly string[];
  readonly agents: readonly string[];
  readonly version: number;
  readonly createdBy: string;
}

/**
 * Repository result of `upsertPreset`. **Discriminated union, not boolean + thrown exceptions** --
 * same rationale as `UpdateAgentRosterOutcome` (F110): version conflict is a repository data fact
 * (`UPDATE ... WHERE version = $expected` affects 0 rows), and the application layer decides
 * which external error to map it to.
 */
export type UpsertPresetOutcome =
  | { readonly kind: "ok"; readonly presetId: string; readonly version: number }
  | { readonly kind: "version-changed" };

export interface UpsertPresetRepoInput {
  readonly presetId: string;
  readonly isNew: boolean;
  readonly openingPrompt: string;
  readonly skills: readonly string[];
  readonly agents: readonly string[];
  readonly expectedVersion: number | null;
  readonly createdBy: string;
}

/** Dispatch record (idempotent replay anchor; contract: "same (presetId, targets, version) returns same dispatchId"). */
export interface PresetDispatchRecord {
  readonly dispatchId: string;
  readonly targetCount: number;
}

/** An instance (one "Start" of a preset), bound to a `chat_threads` row (I-39 reuses existing visibility). */
export interface PresetInstanceRecord {
  readonly threadId: string;
  readonly instanceId: string;
}

export interface ChatPresetRepository {
  findPreset(orgId: OrgId, presetId: string): Promise<PresetRecord | null>;

  /**
   * Create / edit a preset. **Each historical version is immutable**: editing produces a new
   * version number without overwriting old-version semantics (known simplification: unlike F04,
   * this table does not store full snapshots of every historical version, only the current version
   * + monotonically increasing version number; see migration header on why `artifact_versions` is not used).
   */
  upsertPreset(
    orgId: OrgId,
    projectId: string,
    input: UpsertPresetRepoInput,
  ): Promise<UpsertPresetOutcome>;

  /**
   * Checks whether agent/skill exists in the org catalog (`org_agents` / `org_skills`, same
   * placeholder discipline as F110; see migration header). Returns the first missing id, or both null if all exist.
   *
   * ⚠ This is **not** I-40's "target visibility scope" check -- that data comes from F15, a
   *   cross-slice dependency not yet landed (see `domain/chat/preset-dispatch-scope.ts` header).
   *   This only checks existence; `dispatchPreset` uses it as a stand-in for the real scope check,
   *   a registered known simplification rather than a final decision.
   */
  findOutOfScopeResource(
    orgId: OrgId,
    agentIds: readonly string[],
    skillIds: readonly string[],
  ): Promise<{ readonly kind: "agent" | "skill"; readonly id: string } | null>;

  /** Number of users matched by the dispatch targets (`targetCount` -- eligible users, not started instances). */
  countDispatchTargets(
    orgId: OrgId,
    projectId: string,
    targets: { readonly plenary: boolean; readonly groupIds: readonly string[]; readonly roles: readonly string[] },
  ): Promise<number>;

  /** Idempotent replay: if the same (presetId, targetsFingerprint, version) was already dispatched, return the original record. */
  findExistingDispatch(
    orgId: OrgId,
    presetId: string,
    targetsFingerprint: string,
    version: number,
  ): Promise<PresetDispatchRecord | null>;

  recordDispatch(
    orgId: OrgId,
    presetId: string,
    targetsFingerprint: string,
    version: number,
    targetCount: number,
    targets: { readonly plenary: boolean; readonly groupIds: readonly string[]; readonly roles: readonly string[] },
  ): Promise<PresetDispatchRecord>;

  /** Whether the actor is within a dispatch's target scope (used for `NOT_DISPATCHED_TO_ACTOR`). */
  isActorDispatchTarget(
    orgId: OrgId,
    presetId: string,
    projectId: string,
    actorId: string,
  ): Promise<boolean>;

  /** Idempotent replay: repeated "Start" by the same user returns the same instance (I-38). */
  findInstanceForActor(
    orgId: OrgId,
    presetId: string,
    actorId: string,
  ): Promise<PresetInstanceRecord | null>;

  /**
   * Create a new instance: **insert a normal thread row** (reusing F108/F109's existing
   * visibility and lifecycle mechanics; `visibilityScope: "private"` ⇒ creator-only readable,
   * so I-39 holds naturally without a second permission system) plus a `chat_preset_instances`
   * registration row. Both execute in a **single transaction**.
   */
  createPresetInstance(
    orgId: OrgId,
    presetId: string,
    actorId: string,
    newThread: NewThreadInput,
  ): Promise<PresetInstanceRecord>;

  /** All instance facts for a preset (`startedBy` is used for I-38's usageCount calculation). */
  listPresetInstances(
    orgId: OrgId,
    presetId: string,
  ): Promise<ReadonlyArray<{ readonly instanceId: string; readonly startedBy: string }>>;
}

export const CHAT_PRESET_REPOSITORY = Symbol("ChatPresetRepository");

/** See `findMessageLocation` above. */
export interface MessageLocation {
  readonly threadId: string;
  readonly projectId: string;
}

/**
 * Persistence shape of a citation (F111). **Sole persistence point for `chat.Citation`** --
 * the message read path (`toMessage` in `get-thread.ts`) currently hardcodes `citations` to `[]`,
 * which is a registered gap.
 *
 * ⚠ This comment previously claimed "the contract has no message-creation port, so the write
 *   side has no home". **That statement became false**: `chat.operations.createMessage`
 *   (`POST /chat/threads/:threadId/messages`) was delivered in PR #429 and is implemented in
 *   `interface/controllers/chat.controller.ts` as `createMessage`. The actual gap is much narrower:
 *   that write port's `in` only has `clientMessageId / text / agentId / attachmentIds` and
 *   **lacks a `citations` field in the contract**, so this table has no producer yet -- not
 *   because "there is no write port".
 *   (A frontend copy of that same false claim once caused the coordinator to file an unnecessary
 *    issue #461, dispatch an unnecessary high-priority task, and reorder two chains' priorities;
 *    see #473. This line is now mechanically checked by `lint-contract-negative-assertion`.)
 *
 * This table exists so `locateCitation` has a real "original" to locate instead of keeping
 * the entire chain stuck in mock mode.
 */
export interface ChatCitationRow {
  readonly citationId: string;
  readonly messageId: string;
  readonly index: number;
  readonly sourceFullName: string;
  readonly anchorKind: "page" | "transcript" | "message";
  readonly anchorPage: number | null;
  readonly anchorRange: string | null;
  readonly anchorMessageId: string | null;
  /** Source artifact of the citation; `SOURCE_ARTIFACT_DELETED` is only checked when non-null. */
  readonly sourceArtifactId: string | null;
}

/**
 * issue #3356 -- **fetch window** for personal thread lists.
 *
 * ⚠ `limit` here means "at most how many **candidate** rows to return", not "final card count":
 *   visibility filtering runs in the application layer, so filtered-out rows have **already been
 *   fetched** by this query. Callers may therefore receive fewer cards than `limit`, and "is there
 *   a next page" must be answered by the **candidate row count**, not the card count (see
 *   `nextCursor` logic in `list-personal-threads.ts`).
 * ⚠ `q` is filtered in SQL rather than in the application layer: search must be able to reach
 *   **not-yet-loaded** historical threads; filtering only within an already-fetched page would
 *   tell users "not found = doesn't exist".
 */
export interface ListPersonalThreadsPage {
  readonly includeArchived: boolean;
  /** Maximum number of candidate rows to fetch. Callers **must** supply it -- "omitting means fetch all" is the exact behavior #3356 removes. */
  readonly limit: number;
  /** Continue **after** this row; `null` = from the start. See `domain/chat/thread-list-cursor.ts`. */
  readonly after: ThreadListCursorKey | null;
  /** Case-insensitive title substring; `null` = no filter. */
  readonly titleQuery: string | null;
}

/** Same shape as `ThreadListCursor` in `domain/chat/thread-list-cursor.ts`. */
export interface ThreadListCursorKey {
  readonly pinned: boolean;
  readonly lastActivityAt: string;
  readonly threadId: string;
}
