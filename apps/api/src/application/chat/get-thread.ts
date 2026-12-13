/**
 * `getThread` -- read thread details; **four-perspective projection happens right here**.
 *
 * ## Observer downgrade means "server does not send", not "frontend does not render" (I-5)
 *
 * The `messages` filter below runs **after fetching bodies and before assembling the response**,
 * so those entries are completely absent from the returned array. The difference from "returning
 * all messages and hiding them by role on the frontend" is not stylistic: in the latter case,
 * the data has already crossed the wire and any devtools, log sampling, or third-party frontend
 * can read it while the UI shows nothing.
 *
 * Falsification lives in `tests/chat/observer-downgrade-server-side.test.ts`: removing the filter
 * line must immediately turn the assertion "transcript body does not appear in response JSON" red.
 * If it stays green ⇒ the test is only checking the frontend.
 *
 * ## Capabilities mean "absent", not "present but disabled"
 *
 * An observer's `capabilities` contain no write capabilities (`CHAT_WRITE_CAPABILITIES` are all absent).
 * Returning a write capability with a disabled flag delegates authorization enforcement to the client.
 *
 * ## ⚠ Contract gap (discovered, not unilaterally patched)
 *
 * `chat.Message` is `.strict()` and **has no body field** -- no `body` / `text`.
 * Thus there is nowhere in the contract for "what a message says". This implementation puts
 * readable text for transcript/artifact cards into `card` (`usecases.md` explicitly states
 * "Observer: transcript cards and approval cards are absent from the response body", indicating
 * `card` carries such content); plain message body requires a contract field addition.
 * **Contracts are changed by humans** (ADR-020); this is only documented here.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import {
  capabilitiesFor, observerMayReadMessage, PERSONAL_THREAD_CAPABILITIES,
} from "../../domain/chat/thread-visibility";
import { messageBadges } from "../../domain/chat/thread-badges";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { ChatCitationRow, ChatMessageRow, ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";

/** Derived from the contract; never duplicated. */
export type GetThreadResult = z.infer<typeof C.operations.getThread.out>;

/** Not visible -- **same exit as "does not exist"** (I-3). Callers must not distinguish them. */
export class ThreadNotVisibleError extends Error {
  constructor() {
    super("thread_not_visible");
  }
}

export interface GetThreadDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
}

export interface GetThreadInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /**
   * 🔴 #594: `null` = take the personal-thread branch (not a placeholder for "omitted").
   * The controller also maps an omitted query parameter to `null`; see `thread()` in `chat.controller.ts`.
   */
  readonly projectId: string | null;
  readonly threadId: string;
}

export async function getThread(
  deps: GetThreadDeps,
  input: GetThreadInput,
): Promise<GetThreadResult> {
  const outcome = await resolveVisibility(deps, input);
  // Single exit for both cases. Two error types would eventually be mapped to two different status codes somewhere.
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const { thread, actor } = outcome;
  // Message bodies are unwrapped through the **same gate** (F02 guarded read path). `decision` is the result just computed --
  // never a freshly constructed `allowed: true`, which would bypass our own gate.
  const guarded = await deps.chat.findMessages(input.orgId, input.threadId);
  if (guarded === null) throw new ThreadNotVisibleError();
  const disclosed = discloseDecided(guarded, outcome.base);
  // `allowed` was already checked above, so this branch is unreachable; kept because `discloseDecided` is a shared gate
  // and future callers might pass a denied decision.
  if (!isDisclosed(disclosed)) throw new ThreadNotVisibleError();
  const all = disclosed.payload;

  // ⭐ This line is "server does not send". Removing it must turn the observer downgrade assertion red.
  const visible = all.filter((m) =>
    actor.projectRole === "observer" ? observerMayReadMessage(m, thread) : true,
  );

  const meta = await deps.chat.findThreadPresentation(input.orgId, input.threadId);
  // Thread was deleted between authorization and fetch. Still use the same exit -- "just existed" is not an externally visible state.
  if (meta === null) throw new ThreadNotVisibleError();

  // #4227: Fetch citations only for **emitted** agent messages (after observer filtering), same tenant, single batch read.
  const agentIds = visible.filter((m) => m.authorKind === "agent").map((m) => m.id);
  const citationRows = agentIds.length > 0 && deps.chat.findCitationsForMessages
    ? await deps.chat.findCitationsForMessages(input.orgId, agentIds)
    : [];
  const byMessage = new Map<string, ChatCitationRow[]>();
  for (const c of citationRows) byMessage.set(c.messageId, [...(byMessage.get(c.messageId) ?? []), c]);

  return {
    thread: {
      id: thread.threadId,
      projectId: thread.projectId,
      groupId: thread.groupId,
      visibilityScope: thread.visibilityScope,
      phase: meta.phase,
      archived: thread.archived,
      createdBy: thread.createdBy,
      lastActivityAt: meta.lastActivityAt,
      version: meta.version,
    },
    // Construct field by field without spreading DB rows: spreading turns "someone added a column to SELECT"
    // into "the response now exposes a field nobody decided to make public" (same as F03 personal-layer-summary).
    messages: visible.map((m) => toMessage(m, byMessage.get(m.id) ?? [])),
    rightTabs: rightTabs(visible),
    // 🔴 #594: Personal threads (`thread.projectId === null`) do not go through `capabilitiesFor` --
    // it dispatches on `ProjectRole`, and a personal thread's `actor.projectRole` is always `null`,
    // which would yield `[]` (`capabilitiesFor(null)` has existing semantics of "no role = no capabilities",
    // whereas `null` here means "this dimension does not apply"; the two `null`s must not share a branch).
    // Reaching this line means `resolveVisibility` already verified creator identity; see `resolvePersonalVisibility`.
    capabilities: thread.projectId === null
      ? [...PERSONAL_THREAD_CAPABILITIES]
      : capabilitiesFor(actor.projectRole),
  };
}

function toMessage(row: ChatMessageRow, citations: readonly ChatCitationRow[]): z.infer<typeof C.Message> {
  return {
    id: row.id,
    authorKind: row.authorKind,
    agentId: row.agentId,
    skill: null,
    thinkingSummary: null,
    // ⭐ I-13: **Same function** as the thread card's "N pending review". Writing `[]` or checking `row.reviewPending`
    //   inline here would make the two numbers match only by coincidence, which breaks on the next edit.
    badges: messageBadges(row),
    citations: citations.map(toCitation),
    toolCallSummary: null,
    // Readable content for transcript/artifact cards. See "Contract gap" in the file header: body can only surface via `card` for now.
    card: row.body,
  };
}

/** `chat_citations` row -> contract `Citation` (with `citationId`, used by frontend `openCitation` to report locate). Constructed field by field. */
function toCitation(c: ChatCitationRow): z.infer<typeof C.Citation> {
  return {
    citationId: c.citationId,
    index: c.index,
    sourceFullName: c.sourceFullName,
    anchor: { kind: c.anchorKind, page: c.anchorPage, range: c.anchorRange, messageId: c.anchorMessageId },
  };
}

/**
 * The right rail always has five tabs, each with a count equal to its list length (I-20).
 *
 * ⚠ For observers, the `transcript` count is a **real 0** (they receive zero transcripts),
 *   not a non-zero number masked to 0. They look identical in the response, but mean the
 *   opposite: masking turns the "count equals list length" invariant into an empty promise.
 */
function rightTabs(visible: readonly ChatMessageRow[]): GetThreadResult["rightTabs"] {
  const transcript = visible.filter((m) => m.rawTranscript).length;
  const counts: Record<z.infer<typeof C.RightTab>, number> = {
    transcript,
    execution: 0,
    insight: 0,
    artifact: 0,
    material: 0,
  };
  // Tabs are **never hidden**, even when count is 0 (V14). Iterate the enum, not only keys with data.
  return C.RightTab.options.map((tab) => ({ tab, count: counts[tab], failed: false }));
}
