/**
 * Tool call chain -- projection over `provenance_events`, not a second table (F111 · uc-8-2 UC-14, I-22).
 *
 * ## Borrowed event type and target kind (tracked gap)
 *
 * `ProvenanceEventType` (`packages/contracts/src/provenance.ts`) is a closed enum with no
 * dedicated `tool-invoked` member yet (ADR-101). Rather than expanding the enum unilaterally,
 * we borrow `"generated"` (unused elsewhere, closer to AI output than `"transformed"`) via
 * `TOOL_CALL_AUDIT_TYPE` so a future ADR can swap one constant. Similarly, `ProvenanceTargetKind`
 * has `thread` but no `message`, so `target` records the thread and `detail` carries `messageId`.
 */
import { provenance as P, chat as C } from "@repo/contracts";
import type { z } from "zod";

/**
 * ⚠ Borrowed provenance event type (see header). Search this constant when a dedicated
 *   `tool-invoked` enum value is ratified by ADR.
 */
export const TOOL_CALL_AUDIT_TYPE: z.infer<typeof P.ProvenanceEventType> = "generated";

/**
 * Detail payload schema for a tool-call provenance event (re-exported from `@repo/contracts`
 * `chat.ToolCallDetail` — never redeclared in backend code).
 */
export const ToolCallDetail = C.ToolCallDetail;

export type ToolCallDetailT = z.infer<typeof ToolCallDetail>;

/** Minimal persisted event row fields needed for projection. */
export interface ToolCallEventRow {
  readonly id: string;
  readonly detail: Record<string, unknown>;
}

export type ToolCall = z.infer<typeof C.ToolCall>;

/**
 * Projects a `provenance_events` row into a `ToolCall`, returning `null` for unrelated
 * thread events whose `detail` does not match `ToolCallDetail`.
 */
export function toToolCall(event: ToolCallEventRow): ToolCall | null {
  const parsed = ToolCallDetail.safeParse(event.detail);
  if (!parsed.success) return null;
  const d = parsed.data;
  return {
    function: d.function,
    args: d.args,
    hitCount: d.hitCount,
    reuseFlag: d.reuseFlag,
    status: d.status,
    tokens: d.tokens,
    callerAgentId: d.callerAgentId,
    model: d.model,
    pipelineVersion: d.pipelineVersion,
    provenanceEventId: event.id,
  };
}

/**
 * Aggregates tool calls (`callCount` is always `calls.length`, I-22 / I-25).
 */
export function summarizeToolCalls(calls: readonly ToolCall[]): {
  callCount: number;
  readVolume: number;
  tokens: number;
} {
  return {
    callCount: calls.length,
    readVolume: calls.reduce((sum, c) => sum + (c.hitCount ?? 0), 0),
    tokens: calls.reduce((sum, c) => sum + c.tokens, 0),
  };
}
