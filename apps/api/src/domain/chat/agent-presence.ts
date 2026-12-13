/**
 * AI team panel presence state -- single computation point (chat bundle `domain.md` I-17 / I-18, uc-8-2 UC-7).
 *
 * ## I-18: Two separate counts computed from one source
 *
 * `presentCount` (present) and `rosterCount` (total roster) are derived as two projections
 * over the same agent list via `agentPanelCounts()`, rather than separate SQL/JS sums.
 *
 * ⚠ Whether "present" includes batch-running agents is open (`domain.md` open item #4).
 *   Contract `chat.AgentPresence` is three-valued (`present`/`away`/`off`), so this file
 *   counts only `present` verbatim until a ruling updates the contract.
 *
 * ## I-17: Every agent must have a non-empty `duty`
 *
 * `assertAgentPanelInvariants` is the sole enforcement point and throws rather than
 * substituting a placeholder string so corrupt data fails loudly.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";

/** Closed three-value presence enum derived from contract `chat.AgentPresence`. */
export type AgentPresenceValue = z.infer<typeof C.AgentPresence>;

/** An agent in the panel/roster. Non-empty `duty` and `roleLabel` are enforced below (I-17). */
export interface AgentPanelAgent {
  readonly id: string;
  readonly abbr: string;
  readonly name: string;
  readonly duty: string;
  /** #1705 (#728 D-1) -- short role title for D2/D5 display, distinct from `duty`. */
  readonly roleLabel: string;
  readonly presence: AgentPresenceValue;
}

export class AgentDutyEmptyError extends Error {
  constructor(public readonly agentId: string) {
    super(`agent_duty_empty:${agentId}`);
  }
}

/** #1705 -- `roleLabel` counterpart to `AgentDutyEmptyError` (kept distinct by field). */
export class AgentRoleLabelEmptyError extends Error {
  constructor(public readonly agentId: string) {
    super(`agent_role_label_empty:${agentId}`);
  }
}

/**
 * Sole enforcement point for I-17. Call before exposing the agent list to callers so empty
 * `duty`/`roleLabel` values are rejected at the read boundary.
 */
export function assertAgentPanelInvariants(agents: readonly AgentPanelAgent[]): void {
  for (const a of agents) {
    if (a.duty.trim().length === 0) throw new AgentDutyEmptyError(a.id);
    if (a.roleLabel.trim().length === 0) throw new AgentRoleLabelEmptyError(a.id);
  }
}

/** I-18 counts. Sole computation point across the repo — callers must not recount separately. */
export interface AgentPanelCounts {
  readonly presentCount: number;
  readonly rosterCount: number;
}

export function agentPanelCounts(agents: readonly AgentPanelAgent[]): AgentPanelCounts {
  return {
    presentCount: agents.filter((a) => a.presence === "present").length,
    rosterCount: agents.length,
  };
}
