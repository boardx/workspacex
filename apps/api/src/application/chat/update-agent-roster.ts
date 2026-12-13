/**
 * `updateAgentRoster` -- update the agent roster for this thread (F110 · uc-8-2 UC-7).
 *
 * ⚠ **`[Roster]` is an empty button in the prototype** (uc-8-2 R3 step 2 `[prototype pending]`),
 *   and the contract notes verbatim "this port's shape is `[design]`" -- see
 *   `KNOWN_CONTRACT_GAPS.C_CHAT_4` in `packages/contracts/src/chat.ts`. Implemented per the
 *   settled contract shape rather than skipping it because the prototype is unfinished.
 *
 * ⚠ **Partial success means full rejection**: validation (unauthorized / version / out-of-scope /
 *   not found) and persistence execute in the **same transaction** inside
 *   `ChatRepository.updateAgentRoster`; this file only maps the repository's discriminated result
 *   to external error types, with no two-phase "add-then-check" calls (the gap between phases is
 *   what causes V7 concurrency bugs, same optimistic-locking pattern as `mutateThread`).
 *
 * ⚠ **Write path shares the read path's visibility check** (I-12 single-source requirement):
 *   call `resolveVisibility` first; invisible and nonexistent share one exit, and observers never
 *   have write access -- identical to `mutateThread`, with no duplicate "who can edit roster" rule.
 *
 * ## Audit event type -- 🔴 known contract gap, not patched unilaterally
 *
 * `provenance.ProvenanceEventType` is a closed enum (ADR-020, human-editable only) with **no**
 * member for "thread roster changed". The closest is `team-changed` ("team membership change"),
 * which describes a **person's** team affiliation rather than a **thread's** agent roster -- an
 * imperfect semantic fit. Same root cause as the `C_CHAT_5` / ADR-101 gap F109 reported:
 * **F109 initially logged all three thread actions as `human-edited`, and ADR-101 later added
 * dedicated `thread-created/renamed/deleted` types upon human approval.**
 * Following the same discipline here: **do not invent strings for the contract** (agents must
 * not edit `packages/contracts/src/**`), temporarily use the closest `team-changed`, and
 * document the mismatch here so a future ADR can add a dedicated `thread-agent-roster-changed`
 * (matching F109's `thread-*` naming convention).
 */
import type { OrgId } from "../../domain/org-id";
import type { ProvenanceWriter } from "../provenance/ports";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import { NoWriteRoleError, ThreadArchivedReadonlyError, VersionChangedError } from "./mutate-thread";

/** `AGENT_OUT_OF_SCOPE`. The added agent is not in this org's agent catalog (`org_agents`). */
export class AgentOutOfScopeError extends Error {
  constructor(public readonly agentId: string) {
    super(`agent_out_of_scope:${agentId}`);
  }
}

/** `AGENT_NOT_FOUND`. The agent to remove is not in this thread's roster. */
export class AgentNotFoundError extends Error {
  constructor(public readonly agentId: string) {
    super(`agent_not_found:${agentId}`);
  }
}

export interface UpdateAgentRosterDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly provenance: ProvenanceWriter;
}

export interface UpdateAgentRosterInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /** issue #2052 (CK-P7) — `null` = personal thread, same as `getAgentPanel`. */
  readonly projectId: string | null;
  readonly threadId: string;
  readonly add: readonly string[];
  readonly remove: readonly string[];
  readonly expectedRosterVersion: number;
}

export interface UpdateAgentRosterResult {
  readonly rosterVersion: number;
  readonly agents: ReadonlyArray<{
    readonly id: string;
    readonly abbr: string;
    readonly name: string;
    readonly duty: string;
    /** #1705 (#728 D-1) — same as `AgentPanelAgent.roleLabel`. */
    readonly roleLabel: string;
    readonly presence: "present" | "away" | "off";
  }>;
  readonly auditEventId: string;
}

export async function updateAgentRoster(
  deps: UpdateAgentRosterDeps,
  input: UpdateAgentRosterInput,
): Promise<UpdateAgentRosterResult> {
  const outcome = await resolveVisibility(deps, input);
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  // Archived threads are read-only—all write operations are denied (I-15), including roster changes.
  if (outcome.thread.archived) {
    await auditRefusal(deps, input, "THREAD_ARCHIVED_READONLY");
    throw new ThreadArchivedReadonlyError();
  }

  // issue #2052 (CK-P7) — personal thread exemption, for the **exact same reason** ruled by humans
  // on 2026-08-21 in `land-as-artifact.ts` (that comment is the authoritative source; not repeating it
  // in full here): a personal thread's `outcome.actor.projectRole` is always `null`, which does not mean "no permission",
  // but rather "the project-role dimension does not apply"—reaching this line means `resolveVisibility` already verified
  // `actorUserId === thread.createdBy` (`resolvePersonalVisibility` gate ②; non-creators exit through
  // the same path as "not found"). Reusing the project-thread `role === null ⇒ 403` check would reject the creator
  // from their own thread, even though `PERSONAL_THREAD_CAPABILITIES` explicitly grants `thread.mutate`
  // —causing the frontend to render an "Edit" roster button that always 403s, the exact fake-button defect repeatedly failed in this repo.
  //
  // ⚠ Project-thread branch is completely untouched: `role === null` there genuinely means "no project role".
  const isPersonalThread = outcome.thread.projectId === null;
  if (!isPersonalThread) {
    const role = outcome.actor.projectRole;
    if (role === null || role === "observer") {
      await auditRefusal(deps, input, "NO_WRITE_ROLE");
      throw new NoWriteRoleError();
    }
  }

  const result = await deps.chat.updateAgentRoster(
    input.orgId,
    input.threadId,
    input.add,
    input.remove,
    input.expectedRosterVersion,
  );

  if (result.kind === "version-changed") throw new VersionChangedError();
  if (result.kind === "agent-out-of-scope") {
    await auditRefusal(deps, input, "AGENT_OUT_OF_SCOPE");
    throw new AgentOutOfScopeError(result.agentId);
  }
  if (result.kind === "agent-not-found") {
    await auditRefusal(deps, input, "AGENT_NOT_FOUND");
    throw new AgentNotFoundError(result.agentId);
  }

  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    // 🔴 See file header "Audit event type" section: `team-changed` is a known ill-fitting placeholder, not a final decision.
    type: "team-changed",
    actorId: input.userId,
    target: { kind: "thread", id: input.threadId },
    detail: {
      projectId: input.projectId,
      add: input.add,
      remove: input.remove,
      rosterVersion: result.rosterVersion,
    },
  });

  return { rosterVersion: result.rosterVersion, agents: result.agents, auditEventId };
}

async function auditRefusal(
  deps: UpdateAgentRosterDeps,
  input: UpdateAgentRosterInput,
  reason: string,
): Promise<void> {
  await deps.provenance.append({
    orgId: input.orgId,
    type: "unauthorized-attempt",
    actorId: input.userId,
    target: { kind: "thread", id: input.threadId },
    detail: { chatOp: "update-agent-roster", projectId: input.projectId, reason },
  });
}
