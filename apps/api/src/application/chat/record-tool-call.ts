/**
 * `recordToolCall` -- persist a tool call event (write half of F111 · uc-8-2 UC-14).
 *
 * ## Who calls it, and why there is no HTTP route here
 *
 * The repo currently has **no** agent execution engine (`agent-runtime` bundle comes after
 * phase-01): no code path writes this row during a real tool invocation. This function is
 * therefore the **write half of the contract** -- answering where the rows projected by
 * `expandToolCallChain` (the read half) come from -- rather than pretending a full agent
 * orchestration layer is wired up. Tests call it directly to construct fixtures, in the same
 * role as the three lifecycle events in `mutate-thread.ts` and `recordBackflow` in
 * `record-audit.ts`: a **single** write entry point rather than callers hand-assembling `detail`.
 *
 * ## Borrowed type -- see `domain/chat/tool-call-projection.ts` header
 *
 * `TOOL_CALL_AUDIT_TYPE` is not a new semantic; it is a borrowed existing value after reporting the gap.
 */
import type { OrgId } from "../../domain/org-id";
import {
  TOOL_CALL_AUDIT_TYPE,
  ToolCallDetail,
  type ToolCallDetailT,
} from "../../domain/chat/tool-call-projection";
import type { ProvenanceWriter } from "../provenance/ports";

export interface RecordToolCallInput {
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly actorId: string;
  readonly call: ToolCallDetailT;
}

/** `ToolCallDetail` failed validation -- caller passed a malformed detail payload. */
export class ToolCallDetailInvalidError extends Error {
  constructor(readonly issues: string) {
    super("tool_call_detail_invalid");
  }
}

export async function recordToolCall(
  writer: ProvenanceWriter,
  input: RecordToolCallInput,
): Promise<string> {
  // Validate once before writing. If a persisted row does not even satisfy its own detail schema,
  // the read half (`toToolCall`) would silently skip it -- meaning "the call vanished from the chain",
  // which is far worse than failing loudly on write.
  const parsed = ToolCallDetail.safeParse(input.call);
  if (!parsed.success) throw new ToolCallDetailInvalidError(parsed.error.message);

  return writer.append({
    orgId: input.orgId,
    type: TOOL_CALL_AUDIT_TYPE,
    actorId: input.actorId,
    // target = thread, messageId goes in detail. See `tool-call-projection.ts` header
    // ("target dimension is also borrowed") -- same handling as `mutate-thread.ts` placing projectId
    // in detail (temporary shape while ADR-101 Decision B remains undecided).
    target: { kind: "thread", id: input.threadId },
    detail: parsed.data,
  });
}
