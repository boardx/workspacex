/**
 * `listPersonalThreads` -- #594: **personal** thread card list grouped by today/this week.
 *
 * Follows the exact filtering discipline of `list-threads.ts`, changing only the candidate source and authorization branch:
 *   - Candidate rows come from `listPersonalThreads` (new method), not `listProjectThreads`;
 *   - Every candidate still passes individually through `resolveVisibility` (`projectId: null`, taking the personal branch) --
 *     we do not treat SQL `WHERE` ("return only my own") as the visibility check; that WHERE clause is only for performance,
 *     and the actual "can the caller view this" question is still answered by the same function (I-12 single-source requirement; see `ports.ts` header).
 *   - Capabilities do not query any project role -- personal threads have no such concept and always return
 *     `PERSONAL_THREAD_CAPABILITIES` (same rationale as #489: creating the first thread must work even with zero existing threads).
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { PERSONAL_THREAD_CAPABILITIES } from "../../domain/chat/thread-visibility";
import {
  threadBadgeState,
  threadCardStatus,
  toContractBadges,
  type AgentRunStatusFact,
} from "../../domain/chat/thread-badges";
import { THREAD_GROUP_ORDER, threadGroupLabel } from "../../domain/chat/thread-grouping";
import { decodeThreadListCursor, encodeThreadListCursor } from "../../domain/chat/thread-list-cursor";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { Clock } from "../auth/ports";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";

export type ListPersonalThreadsResult = z.infer<typeof C.operations.listPersonalThreads.out>;
type ThreadCard = z.infer<typeof C.ThreadCard>;

export interface ListPersonalThreadsDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly clock: Clock;
}

export interface ListPersonalThreadsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly includeArchived?: boolean;
  /** issue #3356 -- defaults to `THREAD_PAGE_SIZE` (30) when omitted. **Omitting it no longer means fetching all.** */
  readonly limit?: number;
  /** Pass the previous page's `nextCursor` back verbatim; malformed cursors start from the beginning without error. */
  readonly cursor?: string;
  /** Title substring search. **Filtered server-side**, so historical conversations not yet paginated can still be found. */
  readonly q?: string;
}

export async function listPersonalThreads(
  deps: ListPersonalThreadsDeps,
  input: ListPersonalThreadsInput,
): Promise<ListPersonalThreadsResult> {
  const includeArchived = input.includeArchived === true;
  const limit = clampLimit(input.limit);
  const titleQuery = normalizeQuery(input.q);

  // issue #3356 -- **fetch one extra row**. This row is never returned to the user; its only purpose is
  // to answer "is there a next page". See the `LIMIT $7` comment in `pg-chat-repository.ts`:
  // guessing based on "did this page fill limit" yields a "Load more" button that opens empty whenever
  // the total count is an exact multiple of limit -- the exact "clicked with no effect" bug we just fixed.
  const fetched = await deps.chat.listPersonalThreads(input.orgId, input.userId, {
    includeArchived,
    limit: limit + 1,
    after: decodeThreadListCursor(input.cursor),
    titleQuery,
  });
  const hasMore = fetched.length > limit;
  const candidates = hasMore ? fetched.slice(0, limit) : fetched;

  /**
   * ⚠ The cursor is taken from the **last candidate row of this page**, not the last visible card. Visibility filtering
   *   happens below, and filtered-out rows have **already been consumed by this query** -- using the last visible card as
   *   the cursor would cause the next page to rescan those invisible rows; in the extreme case (an entire page is invisible),
   *   card count is 0 with no "last card" available, causing pagination to **stall in place**.
   * ⚠ This does not violate V9 (never leak the count of "existing but invisible" items): the cursor is an opaque position,
   *   contains no counts, and does not reveal how many rows were skipped.
   */
  const lastRow = candidates[candidates.length - 1];
  const nextCursor = hasMore && lastRow !== undefined
    ? encodeThreadListCursor({
      pinned: lastRow.pinned,
      lastActivityAt: lastRow.lastActivityAt,
      threadId: lastRow.threadId,
    })
    : null;

  // Always returned without querying anything -- whether a user can create their first personal thread does not depend on how many already exist (same as #489).
  const capabilities = [...PERSONAL_THREAD_CAPABILITIES];

  const now = deps.clock.now();
  const byLabel = new Map<string, ThreadCard[]>();

  // #2094: fetch status and artifact counts **in a single batch**, not per thread inside `buildCard`.
  // Per-thread queries would stack two more N+1s onto a path that already has `findMessages` N+1 (N threads = 3N queries).
  // Fetching facts for the candidate set **before** visibility filtering is safe: the fetched data is only read by cards that survive filtering,
  // and authorization still runs per thread through `resolveVisibility` without bypassing anything.
  const candidateIds = candidates.map((row) => row.threadId);
  const [latestRunStatuses, artifactCounts] = await Promise.all([
    deps.chat.latestRunStatusByThread(input.orgId, candidateIds),
    deps.chat.countArtifactsByThread(input.orgId, candidateIds, input.userId),
  ]);

  for (const row of candidates) {
    // Always assigned to a group since 2026-09-07 (Today / This Week / Earlier); see `thread-grouping.ts` header (decision 11).
    const label = threadGroupLabel(new Date(row.lastActivityAt), now);

    const outcome = await resolveVisibility(deps, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: null,
      threadId: row.threadId,
    });
    // Invisible and nonexistent are indistinguishable: excluded from lists and from all counts (same discipline as uc-8-5 V9).
    if (outcome.kind !== "allow") continue;

    const card = await buildCard(deps, input.orgId, row, outcome, {
      latestRunStatus: (latestRunStatuses.get(row.threadId) ?? null) as AgentRunStatusFact | null,
      artifactCount: artifactCounts.get(row.threadId) ?? 0,
    });
    if (card === null) continue;
    const bucket = byLabel.get(label) ?? [];
    bucket.push(card);
    byLabel.set(label, bucket);
  }

  if (byLabel.size === 0) return { groups: [], capabilities, nextCursor };

  // ⚠ Do not re-sort here: `candidates` is already totally ordered by `listPersonalThreads` via
  // `ORDER BY pinned DESC, last_activity_at DESC, id DESC` (since #3356; see
  // `thread-list-cursor.ts`). The loop above pushes each card into `byLabel`
  // in arrival order, naturally preserving that order. There used to be a `.sort((a, b) =>
  // a.lastActivityAt < b.lastActivityAt ? 1 : -1)` here: it always returned `-1` on ties, violating
  // `compareFn`'s total-order contract (must return `0` when `a === b`), causing unstable relative
  // ordering on timestamp ties -- one of the backend root causes of "clicking row N selects an adjacent row":
  // every background list refresh on the frontend re-triggered this unstable sort, letting two adjacent cards
  // with the same timestamp swap positions so the clicked pixel no longer matched the rendered card. Drop the
  // JS re-sort and trust SQL's stable total order (`id` breaks ties).
  return {
    groups: THREAD_GROUP_ORDER.map((label) => ({
      label,
      cards: byLabel.get(label) ?? [],
    })),
    capabilities,
    nextCursor,
  };
}

/**
 * issue #3356 -- items per page. **Defaults to pagination** (`THREAD_PAGE_SIZE`),
 * rather than "return everything when omitted" -- the latter is the exact behavior this issue removes.
 * Bounds match the contract `listPersonalThreads.in.limit` (`.min(1).max(300)`) --
 * the contract guards the boundary, and this is the **server-side fallback of the same rule**
 * (HTTP query strings arrive as strings, so a parsed `NaN` must never turn into `LIMIT NaN`).
 */
function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return C.THREAD_PAGE_SIZE;
  return Math.min(300, Math.max(1, Math.trunc(limit)));
}

/** Blank string means no search -- `q=""` (clearing the search box) must not become a tautological "match empty string" filter. */
function normalizeQuery(q: string | undefined): string | null {
  const trimmed = q?.trim();
  return trimmed ? trimmed : null;
}

async function buildCard(
  deps: ListPersonalThreadsDeps,
  orgId: OrgId,
  row: Awaited<ReturnType<ChatRepository["listPersonalThreads"]>>[number],
  outcome: Extract<Awaited<ReturnType<typeof resolveVisibility>>, { kind: "allow" }>,
  /** #2094: two facts fetched in batch; see call site. */
  facts: { readonly latestRunStatus: AgentRunStatusFact | null; readonly artifactCount: number },
): Promise<ThreadCard | null> {
  const guarded = await deps.chat.findMessages(orgId, row.threadId);
  if (guarded === null) return null;
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) return null;

  // Personal threads **bypass** `observerMayReadMessage` filtering -- that function intentionally excludes
  // `private`/`member-private` messages (observers cannot see private chats), whereas a personal thread's
  // default `visibilityScope` is `private` (see `createPersonalThread`).
  // Without this guard, `observerMayReadMessage` would filter out every message of the creator's own thread
  // as "private chat invisible to observers" -- treating the creator as an observer rather than downgrading an observer.
  // Reaching this point already proves the caller is the creator (`resolvePersonalVisibility` I-3 gate);
  // personal threads have no observer concept, so all visible messages go directly into the card.
  const visible = disclosed.payload;

  const state = threadBadgeState({
    messages: visible,
    transcribing: row.transcribing,
    archived: row.archived,
  });

  return {
    id: row.threadId,
    title: row.title,
    subtitle: "",
    badges: toContractBadges(state),
    // #2094: `agentSummary` has been removed and replaced by these two structured fields.
    // ⚠ `hasMessages` is determined from **visible** messages, not raw repository count: a thread whose messages are all
    //   invisible to the caller is "not started" from their perspective; showing "completed" would be misleading.
    status: threadCardStatus({
      hasMessages: visible.length > 0,
      latestRunStatus: facts.latestRunStatus,
    }),
    artifactCount: facts.artifactCount,
    lastActivityAt: row.lastActivityAt,
    visibilityScope: row.visibilityScope,
    pinned: row.pinned,
  };
}
