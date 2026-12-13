/**
 * `getAgentPanel` -- read AI team panel (F110 · uc-8-2 UC-7).
 *
 * ⚠ Dependency failure returns an error rather than an empty panel (verbatim from contract
 *   `getAgentPanel` note) -- an empty array would be read as "this thread has no agents", when
 *   actually it "could not be fetched". So when `findAgentRoster` returns `null`, throw
 *   `ThreadNotVisibleError` (same as `getThread`'s handling of "thread vanished after auth",
 *   keeping a single exit rather than inventing a second denial shape for "panel unavailable").
 *
 * ⚠ **Two counts kept separate (I-18)**: do not recompute `presentCount`/`rosterCount` here --
 *   the sole algorithm lives in `domain/chat/agent-presence.ts`, and this file only calls it.
 *
 * ## 🟡 `rosterVersion` added in #513; **contract surface pending human co-sign**
 *
 * `findAgentRoster` has always SELECTed `chat_threads.roster_version`
 * (`findAgentRoster` in `infrastructure/chat/pg-chat-repository.ts`, returning
 * `AgentRosterState.rosterVersion`) -- this file previously just **dropped it**. #513 stops
 * dropping it. So **no computation happens here**: no +1, and no duplicate calculation against
 * the write port. `updateAgentRoster.out.rosterVersion` and this read come from the same column.
 * See the contract `getAgentPanel` header (pending co-sign status is recorded there;
 * **no `design-signoff.md` was modified**).
 */
import type { z } from "zod";
import { chat as C } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import { agentPanelCounts, assertAgentPanelInvariants } from "../../domain/chat/agent-presence";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

/** Derived from the contract; never duplicated. */
export type GetAgentPanelResult = z.infer<typeof C.operations.getAgentPanel.out>;

/**
 * Target route for `[Add from Agent Marketplace]`. **Constant, not config** -- the prototype
 * (`chat-team-panel.tsx`) already wired it to this real route (`/admin/agent`), and the backend
 * simply echoes the same destination in the response body for potential non-web clients rather
 * than inventing a new URL.
 */
export const AGENT_MARKET_ENTRY = "/admin/agent";

export interface GetAgentPanelDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
}

export interface GetAgentPanelInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /**
   * issue #2052 (CK-P7) -- `null` = personal thread (no project), the same domain already
   * supported by `getThread`. `resolveVisibility` already branches on `projectId === null` to
   * `resolvePersonalVisibility` (lines 95-97 of that file); previously this narrowed the type to
   * `string`, blocking personal threads from reading the roster at the **type level** -- not a
   * backend limitation, just a missing `| null` here.
   */
  readonly projectId: string | null;
  readonly threadId: string;
}

export async function getAgentPanel(
  deps: GetAgentPanelDeps,
  input: GetAgentPanelInput,
): Promise<GetAgentPanelResult> {
  const outcome = await resolveVisibility(deps, input);
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const roster = await deps.chat.findAgentRoster(input.orgId, input.threadId);
  if (roster === null) throw new ThreadNotVisibleError();

  // I-17: Every agent must have a non-empty duty. See header of `domain/chat/agent-presence.ts`.
  assertAgentPanelInvariants(roster.agents);
  // I-18: `presentCount` and `rosterCount` are two projections of the same list, not computed separately in two places.
  const { presentCount, rosterCount } = agentPanelCounts(roster.agents);

  return {
    agents: roster.agents.map((a) => ({
      id: a.id,
      abbr: a.abbr,
      name: a.name,
      duty: a.duty,
      roleLabel: a.roleLabel,
      presence: a.presence,
    })),
    presentCount,
    rosterCount,
    marketEntry: AGENT_MARKET_ENTRY,
    // 🟡 #513 (pending human co-sign): forward `chat_threads.roster_version` verbatim from the repository.
    // No recomputation, no +1 -- see file header.
    rosterVersion: roster.rosterVersion,
  };
}
