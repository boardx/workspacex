import type {Attachment as PublicAttachment} from "@repo/contracts/chat-file-upload";
import type { ArtifactContinuationContext } from "@repo/contracts/artifacts-steering";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";
import { AidtContextSelector, aidtContextSelectorJson, AIDT_CONTEXT_LIMITS } from "@repo/contracts/aidt-run-context";
import { computeContentHash } from "../../domain/artifact/content-hash";
import { AidtContextError } from "../aidt-run-context/errors";

export interface PublishedAgentSnapshot {
  /** Server catalog identity only: general is the system default stable name, never a client flag. */
  readonly skillScope?: "agent_pins" | "general";
  readonly agentId: string;
  readonly agentVersionId: string;
  readonly skillVersionIds: readonly string[];
  readonly modelProvider: string;
  readonly modelId: string;
  /**
   * The pinned version's system instructions.
   *
   * Added for `trialRunAgent` (agent-runtime bundle, #595 Line A), which needs the same
   * "one published Agent version, resolved by id" fact this port already answers for the
   * Chat acceptance path -- just with one more column read off the same row. The acceptance
   * path (`pg-chat-message-command-repository.ts`'s `accept`) does not read this field; it
   * only exists here so trial run does not open a second query path to `agent_versions`.
   */
  readonly instructions: string;
}

/** Consumer boundary implemented by the durable Agent catalog from #417. */
export interface PublishedAgentReader {
  resolvePublished(orgId: OrgId, agentId: string, viewerUserId?: string): Promise<PublishedAgentSnapshot | null>;
}

export const PUBLISHED_AGENT_READER = Symbol("PublishedAgentReader");

/**
 * #2038 -- Read port answering "which agent is this org's standard default agent".
 *
 * ## Why a separate interface instead of adding a method to `PublishedAgentReader`
 *
 * `PublishedAgentReader` already has seven consumers (message-roundtrip / agui-bridge / trial-run /
 * followup-suggestions / quick-digital-interview ...), whose test doubles only implement `resolvePublished`.
 * Default resolution currently has only one consumer (`copilotkit-agui.controller.ts`) -- stuffing a method
 * into the old interface would force unrelated test doubles to change for a concept they do not care about.
 * The real adapter (`PgPublishedAgentReader`) implements both interfaces, and DI binds `DEFAULT_AGENT_RESOLVER`
 * via `useExisting` to the same instance, avoiding a second SQL bypass.
 *
 * ## Deterministic rules (structural fix for devapp incident #2038)
 *
 * Returns one deterministic enabled, published agent in the org:
 * 1) `stable_name = agentDefaults.DEFAULT_AGENT_STABLE_NAME` (the general assistant seeded by `ensureDefaultAgent`
 *    during org bootstrap -- its entire purpose is to be the default) takes priority;
 * 2) Otherwise `model_provider = 'deep-agent'` takes priority (full CopilotKit v2 capabilities -- plan steps /
 *    tool steps / HITL -- are only fully supported on the deep-agent provider; see `deepagent-copilotkit-backlog.md`);
 * 3) Ties are broken by `created_at ASC, id ASC` -- earliest created, always returning the same answer.
 * If none exists -> `null`, and the caller surfaces a human-readable error (never fabricate a default).
 */
export interface DefaultAgentResolver {
  resolveDefaultAgentId(orgId: OrgId, viewerUserId?: string): Promise<string | null>;
}

export const DEFAULT_AGENT_RESOLVER = Symbol("DefaultAgentResolver");

/**
 * #1559 -- **Read port on the run-construction path for in-thread temporary skill mounts (F65).**
 *
 * ## Why it lives here instead of reusing `ThreadMountStorePort`
 *
 * `ThreadMountStorePort` (`application/skill/ports.ts`) follows a "read full list -> use case computes -> write back"
 * shape serving the mount/unmount write use cases. Run construction needs a different answer: **which skill version IDs
 * are currently active on this thread and readable by the runtime**. Using the former would scatter the "which rows are
 * runtime-readable" check across callers (see below), which is the exact shape of #1559.
 *
 * ## Return value contains only **Model A** (`skills` / `skill_versions`) version IDs
 *
 * `readPinnedSkills` (`pg-agent-run-repository.ts`) only reads Model A. Putting a legacy Model B mount into
 * `agent_runs.skill_version_ids` causes `execute-run.ts` to fail the entire run with `SKILL_VERSION_UNAVAILABLE`
 * ("pinned N, read back M < N"), turning a legacy data issue into a user-visible outage. Filtering happens in the
 * adapter's SQL (JOINable to `skill_versions` + `skills` means Model A), sharing the exact reachability condition
 * as the runtime rather than duplicating rules. For why this is not a DB FK / discriminator column, see
 * `pg-thread-mounted-skill-reader.ts` header -- #1534 (merged) assigned that responsibility to the application layer.
 *
 * ⚠ This is **not** a silent fallback: only legacy Model B rows that are **structurally** unreadable by the runtime
 *   (impossible to create after F190) are excluded; they still appear normally in the mount list. Model A mounts are
 *   not filtered by `published`: if a version is unpublished, the run should fail explicitly rather than silently dropping it.
 *
 * Order: `mounted_at, mount_id` ascending (earlier mounts first) -- the ordering of `skillVersionIds` is a semantic
 * property (see `buildSystemPrompt` header in `execute-run.ts`), so it must be deterministic.
 */
export interface ThreadMountedSkillReader {
  /**
   * ⚠ Returns `Guarded`, following the same discipline as the other read ports in this file (`findAccepted` / `page`):
   *   callers must call `discloseDecided` to unwrap the value. Authorization already happened in `acceptHumanMessage`'s
   *   `authorize()`, but "already checked" is only a **convention** -- `lint-permission-paths.mjs` checks structure
   *   (a repository must import `permission-filter` to count as an authorized read path), and rightly so: a tenant read
   *   port returning a bare array could be reused by a future caller without authorization.
   *
   * `projectId` is descriptive metadata for `Guarded`, same as other read ports here; personal threads
   *   (`projectId === null`) use a synthetic ID, following `findAccepted`.
   *   `requesterTeamId` comes from the server-side thread authorization's org membership; when absent, only org-wide is allowed.
   */
  activeMountedSkillVersionIds(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; requesterTeamId?: string | null },
  ): Promise<Guarded<readonly string[]>>;
}

export const THREAD_MOUNTED_SKILL_READER = Symbol("ThreadMountedSkillReader");

/**
 * #2514 (2026-09-02 human ruling) -- **Read port on the run-construction path for the full set of skills loaded by default for an agent.**
 *
 * Ruling verbatim: skills are not picked by the user in the composer -- the agent loads all enabled skills directly;
 * when a specific agent is selected, that agent's own skill orchestration overrides the global list. This port answers
 * the former: **for this org's currently enabled, runtime-readable skills, what are their active version IDs**.
 *
 * ## Same definition as `listSkills`, not a second rule
 *
 * "Enabled" = the wave2 WHERE clause in `pg-skill-contract-repository.ts` `listAll()` (`skills.status = 'enabled'`,
 * including platform org `org-platform` rows); "active version" = the subquery in that same SQL (latest `published`
 * version). Skills without a published version (draft `current_version_id` is null) are **excluded** -- they have no
 * body to feed to the model anyway.
 *
 * ## Model A only (`skills` / `skill_versions`)
 *
 * Same rationale as `ThreadMountedSkillReader`: `readPinnedSkills` only reads Model A; passing a version whose body
 * cannot be read back would fail the run with `SKILL_VERSION_UNAVAILABLE`.
 *
 * Order: `created_at ASC, id ASC` -- `skillVersionIds` order is a semantic property (see `buildSystemPrompt` header
 * in `execute-run.ts`) and must be deterministic.
 *
 * ⚠ Returns `Guarded`, same discipline as the other read ports in this file: callers must call `discloseDecided`.
 */
export interface EnabledSkillVersionReader {
  currentEnabledSkillVersionIds(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; requesterTeamId?: string | null },
  ): Promise<Guarded<readonly string[]>>;
}

export const ENABLED_SKILL_VERSION_READER = Symbol("EnabledSkillVersionReader");

export interface AcceptedHumanMessage {
  /** Internal immutable request identity; null/absent is an ordinary or historical run. */
  readonly aidtSelectorHash?: string | null;
  /** AIDT replay compares the accepted attachment set, never attaches new material to an old run. */
  readonly attachmentIds?: readonly string[];
  readonly skillScope?: "agent_pins" | "general" | null;
  readonly id: string;
  readonly threadId: string;
  readonly authorId: string;
  readonly text: string;
  readonly clientMessageId: string;
  readonly requestedAgentId: string;
  readonly createdAt: string;
  readonly agentRunId: string;
  readonly runStatus: "queued";
  /**
   * #2693 —— `true` when this call hit `acceptHumanMessage`'s idempotency guard (same
   * `clientMessageId` as an earlier, already-accepted call for this thread/actor) and
   * handed back the ALREADY-RUNNING run instead of creating a new one. `false` for a
   * genuinely fresh accept. Callers that poll a run's progress after this (`agui-bridge.ts`)
   * need this to tell "brand-new run, nothing reported yet" apart from "an in-flight run a
   * RETRIED request just reattached to, which may already have steps/deltas an earlier
   * request already streamed to the client" — see `runAguiBridgeTurn`'s use of this field.
   *
   * Optional (not set by `ChatMessageCommandRepository`'s row mapper — the repository has
   * no notion of "reused", only `acceptHumanMessage` does, which stamps it explicitly on
   * both return paths before handing the value to a caller) so existing repository
   * implementations do not need a matching change.
   */
  readonly reused?: boolean;
}

/**
 * #946 / V9-a F151: projection of attachments linked to a message (read back by `listMessages`). Matches contract
 * `Attachment` (`id/filename/mime/bytes/createdAt`) as its **runtime mapping**, not a second source of truth.
 */
export interface MessageAttachment extends Pick<PublicAttachment,"extractionStatus"|"extractionError"> {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
}

/**
 * #946 / V9-a F151: when linking attachments in `accept`, if any ID in `attachmentIds` does not belong to this thread,
 * is already linked to another message, or does not exist, the repository throws **within the same transaction**, rolling
 * back the entire message write (atomic). The use case catches and converts to `MessageAttachmentNotPendingError`, and
 * the controller maps it to 422 `ATTACHMENT_NOT_PENDING`.
 */
export class AttachmentNotPendingError extends Error {
  constructor() {
    super("ATTACHMENT_NOT_PENDING");
    this.name = "AttachmentNotPendingError";
  }
}

export interface MessagePageRow {
  readonly id: string;
  readonly authorKind: "human" | "agent";
  readonly authorId: string;
  readonly agentId: string | null;
  readonly text: string;
  readonly clientMessageId: string | null;
  readonly agentRunId: string | null;
  readonly replyToMessageId: string | null;
  readonly rawTranscript: boolean;
  readonly visibilityScope: string | null;
  readonly createdAt: string;
}

export type AcceptMessageOutcome =
  | { readonly kind: "created" | "replay"; readonly accepted: AcceptedHumanMessage }
  | { readonly kind: "conflict" };

/** Both acceptance guards use the contract's canonical selector, never a client-provided hash. */
export function prepareAidtMessageSelector(raw: AidtContextSelector | undefined):
  { selector: AidtContextSelector; hash: string } | undefined {
  if (raw === undefined) return undefined;
  if (new TextEncoder().encode(JSON.stringify(raw)).length > AIDT_CONTEXT_LIMITS.selectorBytes) {
    throw new AidtContextError("AIDT_CONTEXT_TOO_LARGE");
  }
  const parsed = AidtContextSelector.safeParse(raw);
  if (!parsed.success) throw new AidtContextError("AIDT_CONTEXT_INVALID");
  return { selector: parsed.data, hash: computeContentHash(new TextEncoder().encode(aidtContextSelectorJson(parsed.data))) };
}

/** Keep ordinary Chat identity unchanged; AIDT additionally freezes its material selector and attachments. */
export function sameAcceptedMessagePayload(
  accepted: AcceptedHumanMessage,
  input: { text: string; selectedAgentId: string; aidtSelectorHash?: string | null; attachmentIds?: readonly string[] },
): boolean {
  if (accepted.text !== input.text || accepted.requestedAgentId !== input.selectedAgentId
    || (accepted.aidtSelectorHash ?? null) !== (input.aidtSelectorHash ?? null)) return false;
  if (input.aidtSelectorHash == null) return true;
  const ids = (value: readonly string[] | undefined) => JSON.stringify([...new Set(value ?? [])].sort());
  return ids(accepted.attachmentIds) === ids(input.attachmentIds);
}

/**
 * #594: all three `projectId` fields changed to `string | null` -- `null` means the message belongs to a personal
 * thread. Repository implementations treat it purely as a nullable filter/storage column and **perform no authorization**
 * (authorization already happened in `message-roundtrip.ts` via `resolveVisibility`; see `ports.ts` header
 * "fetch content only after authorization passes").
 */
export interface ChatMessageCommandRepository {
  findAccepted(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; actorId: string; clientMessageId: string },
  ): Promise<Guarded<AcceptedHumanMessage | null>>;

  accept(
    orgId: OrgId,
    input: {
      threadId: string;
      projectId: string | null;
      actorId: string;
      clientMessageId: string;
      text: string;
      selectedAgentId: string;
      messageId: string;
      runId: string;
      snapshot: PublishedAgentSnapshot;
      /** Validated selector only; the repository prepares authorized source bytes inside its transaction. */
      aidtContext?: AidtContextSelector;
      /**
       * #946 / V9-a F151: pending attachment IDs to link to this message (deduplicated, <=10). Sets `message_id` **in the
       * same transaction**; any ID not belonging to this thread / already linked / nonexistent => throws
       * `AttachmentNotPendingError` and rolls back the whole message (message + attachment linking is atomic). Empty/omitted = no attachments.
       */
      attachmentIds?: readonly string[];
      artifactContinuation?: ArtifactContinuationContext;
      queuedMessageId?: string;
      /**
       * issue #3405 -- This message was produced by carrying over an unapplied interjection from the previous turn;
       * the value is that source run's ID. Stored in `chat_messages.carried_over_from_run_id`, which is the sole
       * criterion for **max depth <= 1** (see trigger in migration 20260911060000): if the carried-over turn itself
       * has unapplied interjections, they are not automatically carried over again, terminating the loop here.
       */
      carriedOverFromRunId?: string;
    },
  ): Promise<Guarded<AcceptMessageOutcome>>;

  /**
   * #946 / V9-a F151: batch-read attachments by message ID (`listMessages` projection). Returns `messageId -> Attachment[]`
   * (ordered by `createdAt, id` ascending). Messages without attachments are omitted from the map.
   */
  attachmentsByMessage(
    orgId: OrgId,
    messageIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly MessageAttachment[]>>;

  page(
    orgId: OrgId,
    input: {
      threadId: string;
      projectId: string | null;
      after: { createdAt: string; messageId: string } | null;
      limit: number;
    },
  ): Promise<Guarded<{ rows: readonly MessagePageRow[]; hasMore: boolean; privacyEpoch?: number; privacyWatermark?: string | null }>>;
}

export const CHAT_MESSAGE_COMMAND_REPOSITORY = Symbol("ChatMessageCommandRepository");

/** Retryable: an earlier message or active run still owns the thread. */
export class QueuedMessageNotReadyError extends Error {}
