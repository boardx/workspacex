/**
 * `listThreads` -- thread card list grouped by today/this week (F109 · uc-8-1 UC-4).
 *
 * ## Filtering happens on the server, using the **exact same** server-side filter
 *
 * Every candidate thread passes through `resolveVisibility` -- the exact same function
 * as `getThread`. This is not just "also calling authorization": if the list wrote its
 * own visibility WHERE clause in SQL, this bundle would have two visibility implementations,
 * and I-12 / X-5 repeatedly state that "the file browser is not a permission bypass" --
 * the same applies to lists. The cost is N authorization queries; the benefit is that
 * it is **impossible** to return a different answer from the detail view.
 *
 * ## ⚠ Falsification record (2026-07-31): there are **two** gates here; the line below is not the only control point
 *
 * Changing `if (outcome.kind !== "allow") continue;` to `if (false) continue;` did **not**
 * turn the assertion "threads from other groups are absent from the response payload" red --
 * because the guarded read path inside `buildCard` (`discloseDecided(guarded, outcome.base)`, F02)
 * cannot unwrap `Guarded` with an `allowed: false` decision, so the card is still dropped.
 *
 * Removing both gates together (also forging `allowed: true` in the decision passed to
 * `discloseDecided`) immediately turned the assertion red, with `t-g2` appearing in the
 * response. ⇒ The assertion **is capable** of catching real leaks and is not vacuous;
 * however, readers of this code should not assume modifying the line below alone changes
 * behavior -- there are **two** real control points, each sufficient to block leaks on its own.
 * (See `MEMBER_PRIVATE_READERS` in `thread-visibility.ts` for the same notation.)
 *
 * The assertion inspects the **response body JSON**, not what the UI renders -- data not
 * rendered by the frontend has already crossed the wire.
 *
 * ## Badges are not computed here
 *
 * See `domain/chat/thread-badges.ts`. This file does only three things: authorize, fetch facts,
 * and call that single function.
 *
 * ## Counts only include **visible** messages
 *
 * `reviewPending` counts messages remaining **after** observer projection. Counting all messages
 * would turn the badge into a side channel: someone who cannot see private messages could
 * infer from "3 pending review" that there are three items they cannot read.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { capabilitiesFor, observerMayReadMessage } from "../../domain/chat/thread-visibility";
import {
  threadBadgeState,
  threadCardStatus,
  toContractBadges,
  type AgentRunStatusFact,
} from "../../domain/chat/thread-badges";
import { THREAD_GROUP_ORDER, threadGroupLabel } from "../../domain/chat/thread-grouping";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { Clock } from "../auth/ports";
import type { ProjectNameLookupPort } from "../project/ports";
import type { ChatRepository } from "./ports";
import { resolveChatProjectLayer, resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";

export type ListThreadsResult = z.infer<typeof C.operations.listThreads.out>;
type ThreadCard = z.infer<typeof C.ThreadCard>;

export interface ListThreadsDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly clock: Clock;
  /** #728 D4 -- Thread header/card subtitle must show the project name; see the header of `ports.ts`. */
  readonly projects: ProjectNameLookupPort;
}

export interface ListThreadsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly filter?: "all" | "project" | "my-agents";
  readonly includeArchived?: boolean;
}

export async function listThreads(
  deps: ListThreadsDeps,
  input: ListThreadsInput,
): Promise<ListThreadsResult> {
  const includeArchived = input.includeArchived === true;
  const candidates = await deps.chat.listProjectThreads(input.orgId, input.projectId, {
    includeArchived,
  });

  // Project-level capabilities (#489). Must **not** be derived inside the loop below -- the loop authorizes per thread,
  // so it never runs when there are zero threads, whereas "can create the first thread" must be answered at zero threads.
  // The source of truth is still `capabilitiesFor`, the exact same function as `getThread`; here we simply
  // expose it through another read port without a second authorization path.
  // #4615: Project-layer identity goes through `resolveChatProjectLayer` (= `resolveProjectLayer`, same criterion as `resolveVisibility`),
  // so leads/collaborators of general projects also receive "can create first thread" at zero threads.
  const layer = await resolveChatProjectLayer(deps.repo, input.userId, input.projectId, input.orgId);
  const capabilities = capabilitiesFor(layer.role, layer.containerKind);

  // #728 D4 -- Query once and feed to every card under this project, instead of querying the same project name per thread.
  const projectName = await deps.projects.findName(input.orgId, input.projectId);

  const now = deps.clock.now();
  const byLabel = new Map<string, ThreadCard[]>();

  // 🔴 #2094: Fetch status and artifact counts **in a single batch**. Per-thread queries would stack two more
  // N+1s onto a path that already has `findMessages` N+1. Fetching facts for the candidate set before visibility
  // filtering is safe: fetched data is only read by cards that survive filtering, and authorization still runs per thread via `resolveVisibility`.
  const candidateIds = candidates.map((row) => row.threadId);
  const [latestRunStatuses, artifactCounts] = await Promise.all([
    deps.chat.latestRunStatusByThread(input.orgId, candidateIds),
    deps.chat.countArtifactsByThread(input.orgId, candidateIds, input.userId),
  ]);

  for (const row of candidates) {
    // Since 2026-09-07, `threadGroupLabel` always returns a bucket (today/this week/earlier) and never returns
    // `null` -- see its file header (decision 11). There is no longer an early exit skipping authorization.
    const label = threadGroupLabel(new Date(row.lastActivityAt), now);

    const outcome = await resolveVisibility(deps, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
      threadId: row.threadId,
    });
    // Invisible and nonexistent are the same here: neither enters the list nor **any count**.
    // Returning "N more hidden threads" is the exact leak prohibited by uc-8-5 V9.
    if (outcome.kind !== "allow") continue;

    const card = await buildCard(deps, input.orgId, row, outcome, projectName, {
      latestRunStatus: (latestRunStatuses.get(row.threadId) ?? null) as AgentRunStatusFact | null,
      artifactCount: artifactCounts.get(row.threadId) ?? 0,
    });
    if (card === null) continue;
    const bucket = byLabel.get(label) ?? [];
    bucket.push(card);
    byLabel.set(label, bucket);
  }

  // Empty state: **`groups: []`**, no sample threads generated (contract `listThreads` note / V4).
  // ⚠ Still return `capabilities` -- the empty state is precisely when it is most needed (#489).
  if (byLabel.size === 0) return { groups: [], capabilities };

  // Group headers are always present (R8): when content exists, both groups appear even if one is empty -- otherwise
  // "no conversations today" would be indistinguishable in the UI from "the Today group is not implemented".
  // ⚠ Do not re-sort here: `candidates` is already totally ordered by `listProjectThreads` via
  // `ORDER BY last_activity_at DESC, t.id`, and the loop above pushes each card into `byLabel`
  // in arrival order, preserving order naturally. Previously there was a `.sort((a, b) =>
  // a.lastActivityAt < b.lastActivityAt ? 1 : -1)` that always returned `-1` on ties, violating
  // `compareFn`'s total-order contract (must return `0` when `a===b`) and causing unstable relative
  // ordering on timestamp ties -- the same issue existed in `list-personal-threads.ts` (same fact
  // declared in two places; see AGENTS.md discipline), so both had to be fixed together. Remove the JS
  // re-sort and trust the stable total order already provided by SQL (`id` breaks ties).
  return {
    groups: THREAD_GROUP_ORDER.map((label) => ({
      label,
      cards: byLabel.get(label) ?? [],
    })),
    capabilities,
  };
}

async function buildCard(
  deps: ListThreadsDeps,
  orgId: OrgId,
  row: Awaited<ReturnType<ChatRepository["listProjectThreads"]>>[number],
  outcome: Extract<Awaited<ReturnType<typeof resolveVisibility>>, { kind: "allow" }>,
  projectName: string | null,
  /** 🔴 #2094: Two batch-fetched facts; see call site. */
  facts: { readonly latestRunStatus: AgentRunStatusFact | null; readonly artifactCount: number },
): Promise<ThreadCard | null> {
  // Message bodies are unwrapped through the guarded read path using the **just-computed decision** -- never a freshly forged allow.
  const guarded = await deps.chat.findMessages(orgId, row.threadId);
  if (guarded === null) return null;
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) return null;

  // ⭐ Exact same filter as `getThread` (`observerMayReadMessage`).
  //   Counts therefore only cover messages this user can actually read -- see "Counts only include visible messages" in the file header.
  const visible = disclosed.payload.filter((m) =>
    outcome.actor.projectRole === "observer" ? observerMayReadMessage(m, row) : true,
  );

  const state = threadBadgeState({
    messages: visible,
    transcribing: row.transcribing,
    archived: row.archived,
  });

  return {
    id: row.threadId,
    title: row.title,
    // #728 D4 (human decision #831 D-3 Option A: "only display layers that actually exist; do not invent a project phase/
    // week model") -- the subtitle shows the **project name**, not a status line: "Transcribing" / "Archived" already have
    // their own slot (`badges`, see below); stuffing them here would create an unparseable status field.
    // If the project is not found (theoretically impossible -- `resolveVisibility` already confirmed the thread
    // belongs to this project), leave it empty rather than fabricating fallback copy like "Unknown project".
    subtitle: projectName ?? "",
    badges: toContractBadges(state),
    // 🔴 #2094: `agentSummary` has been removed and replaced by these two structured fields.
    // ⚠ `hasMessages` is determined from **visible** messages (after observer filtering), not raw repository count:
    //   a thread whose messages are all invisible to the caller appears as "not started yet" to them.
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
